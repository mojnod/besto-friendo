import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import ts from "typescript";

const nodeRequire = createRequire(import.meta.url);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function transpile(path) {
  return ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}

/** expo-crypto's AES-GCM, done with Node's: same combined layout (12-byte nonce, ciphertext, 16-byte tag). */
function nodeAes() {
  class AESEncryptionKey {
    constructor(bytes) { this.raw = bytes; }
    static async generate() { return new AESEncryptionKey(randomBytes(32)); }
    static async import(text, encoding) {
      const bytes = Buffer.from(text, encoding);
      if (bytes.length !== 32) throw new Error("bad key size");
      return new AESEncryptionKey(bytes);
    }
    async encoded(encoding) { return this.raw.toString(encoding); }
  }
  class AESSealedData {
    constructor(bytes) { this.bytes = bytes; }
    // Android's native fromCombined takes bytes only (`combined: ByteArray`), and expo-crypto's JavaScript passes a
    // string through unchanged, so a string throws there. Build 11 shipped passing a string; this fake now refuses it too.
    static fromCombined(combined) {
      if (!(combined instanceof Uint8Array)) throw new TypeError("Cannot convert String to ByteArray");
      return new AESSealedData(Buffer.from(combined));
    }
    async combined(encoding) { return encoding === "base64" ? this.bytes.toString("base64") : new Uint8Array(this.bytes); }
  }
  return {
    AESEncryptionKey, AESSealedData, AESKeySize: { AES256: 256 },
    async aesEncryptAsync(plaintext, key, { additionalData }) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key.raw, iv);
      cipher.setAAD(Buffer.from(additionalData));
      const body = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
      return new AESSealedData(Buffer.concat([iv, body, cipher.getAuthTag()]));
    },
    async aesDecryptAsync(sealed, key, { additionalData }) {
      const { bytes } = sealed;
      const decipher = createDecipheriv("aes-256-gcm", key.raw, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(additionalData));
      decipher.setAuthTag(bytes.subarray(bytes.length - 16));
      return new Uint8Array(Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]));
    },
  };
}

/** AsyncStorage in memory. */
function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: async (key) => store.get(key) ?? null,
    setItem: async (key, value) => { store.set(key, value); },
    removeItem: async (key) => { store.delete(key); },
    getAllKeys: async () => [...store.keys()],
    multiRemove: async (keys) => { for (const key of keys) store.delete(key); },
  };
}

/** The real secure-storage module, with a keystore in memory. */
function loadSecureStorage({ storage = memoryStorage(), keystore = new Map(), os = "android", failKeystore = false, aes = nodeAes() } = {}) {
  const exports = {};
  const secureStore = {
    getItemAsync: async (key) => { if (failKeystore) throw new Error("keystore unavailable"); return keystore.get(key) ?? null; },
    setItemAsync: async (key, value) => { keystore.set(key, value); },
  };
  const modules = {
    "@react-native-async-storage/async-storage": { __esModule: true, default: storage },
    "expo-crypto": aes,
    "expo-secure-store": secureStore,
    "react-native": { Platform: { OS: os } },
    fflate: nodeRequire("fflate"),
  };
  vm.runInNewContext(transpile("src/data/secure-storage.ts"), { exports, Uint8Array, Promise, TextEncoder, TextDecoder, atob, require: (name) => modules[name] });
  return { module: exports, storage, keystore };
}

// ---- Sealing

test("a sealed value opens under its own name, and not under another or with another key", async () => {
  const keystore = new Map();
  const { module } = loadSecureStorage({ keystore });
  const sealed = await module.sealValue("thread:a", "see you at episode 12 ✨");
  assert.ok(module.isSealed(sealed));
  assert.ok(!sealed.includes("episode"));
  assert.equal(await module.openValue("thread:a", sealed), "see you at episode 12 ✨");
  assert.equal(await loadSecureStorage({ keystore }).module.openValue("thread:a", sealed), "see you at episode 12 ✨", "the next launch reads it");
  assert.equal(await module.openValue("thread:b", sealed), null, "moved to another name");
  assert.equal(await loadSecureStorage().module.openValue("thread:a", sealed), null, "another key");
  const damaged = sealed.slice(0, -6) + (sealed.slice(-6, -2) === "AAAA" ? "BBBB" : "AAAA") + sealed.slice(-2);
  assert.equal(await module.openValue("thread:a", damaged), null, "changed");
  assert.equal(await module.openValue("thread:a", "plain text"), "plain text", "saved before sealing");
});

test("two writes of the same text do not look alike", async () => {
  const { module } = loadSecureStorage();
  assert.notEqual(await module.sealValue("n", "same"), await module.sealValue("n", "same"));
});

// ---- The device cache

function loadDeviceCache({ open } = {}) {
  const storage = memoryStorage();
  const held = [];
  // Sealing that waits until the test lets it finish, the way native encryption answers a moment later.
  const secure = {
    isSealed: (raw) => raw.startsWith("za1:"),
    sealValue: (_name, text) => new Promise((resolve) => held.push(() => resolve(`za1:${text}`))),
    openValue: open ?? (async (_name, raw) => raw.startsWith("za1:") ? raw.slice(4) : raw),
  };
  const exports = {};
  vm.runInNewContext(transpile("src/data/device-cache.ts"), { exports, JSON, Map, Promise, require: (name) => name === "./secure-storage" ? secure : { __esModule: true, default: storage } });
  const release = async () => { while (held.length) held.shift()(); await settle(); };
  return { cache: exports, storage, release };
}

test("a sealed copy is kept sealed and reads back", async () => {
  const { cache, storage, release } = loadDeviceCache();
  cache.writeDeviceCache("thread:u:c", ["hi"], { sealed: true });
  await release();
  assert.equal(storage.store.get("besto:cache:v1:thread:u:c"), "za1:[\"hi\"]");
  assert.deepEqual(await cache.readDeviceCache("thread:u:c", { sealed: true }), ["hi"]);
});

test("a removal or sign-out is not undone by a write that was still sealing", async () => {
  const { cache, storage, release } = loadDeviceCache();
  cache.writeDeviceCache("thread:u:c", ["old"], { sealed: true });
  cache.removeDeviceCache("thread:u:c");
  cache.writeDeviceCache("draft:u:c", "typing", { sealed: true });
  await cache.clearDeviceCache();
  await release();
  assert.equal(storage.store.size, 0);
});

test("only the newest of two sealed writes lands", async () => {
  const { cache, storage, release } = loadDeviceCache();
  cache.writeDeviceCache("k", 1, { sealed: true });
  cache.writeDeviceCache("k", 2, { sealed: true });
  await release();
  assert.equal(storage.store.get("besto:cache:v1:k"), "za1:2");
});

test("a copy saved before sealing still reads, and is sealed as it is read", async () => {
  const { cache, storage, release } = loadDeviceCache();
  storage.store.set("besto:cache:v1:thread:u:c", "[\"older\"]");
  assert.deepEqual(await cache.readDeviceCache("thread:u:c", { sealed: true }), ["older"]);
  await release();
  assert.equal(storage.store.get("besto:cache:v1:thread:u:c"), "za1:[\"older\"]");
});

test("a private read already in progress cannot restore a legacy cache after sign-out", async () => {
  let startOpen;
  const opening = new Promise((resolve) => { startOpen = resolve; });
  let finishOpen;
  const { cache, storage, release } = loadDeviceCache({ open: () => {
    startOpen();
    return new Promise((resolve) => { finishOpen = resolve; });
  } });
  const name = "besto:cache:v1:thread:u:c";
  storage.store.set(name, '["older"]');
  const reading = cache.readDeviceCache("thread:u:c", { sealed: true });
  await opening;
  await cache.clearDeviceCache();
  finishOpen('["older"]');
  assert.equal(await reading, null);
  await release();
  assert.equal(storage.store.has(name), false);
});

test("an unreadable old value cannot remove a newer value saved while it was opening", async () => {
  let startOpen;
  const opening = new Promise((resolve) => { startOpen = resolve; });
  let finishOpen;
  const { cache, storage, release } = loadDeviceCache({ open: () => {
    startOpen();
    return new Promise((resolve) => { finishOpen = resolve; });
  } });
  const name = "besto:cache:v1:thread:u:c";
  storage.store.set(name, "za1:unreadable");
  const reading = cache.readDeviceCache("thread:u:c", { sealed: true });
  await opening;
  cache.writeDeviceCache("thread:u:c", ["new"], { sealed: true });
  await release();
  finishOpen(null);
  assert.equal(await reading, null);
  await settle();
  assert.equal(storage.store.get(name), 'za1:["new"]');
});

test("a read cannot re-seal a legacy value over a newer write still being encrypted", async () => {
  const { cache, storage, release } = loadDeviceCache();
  const name = "besto:cache:v1:thread:u:c";
  storage.store.set(name, '["older"]');
  cache.writeDeviceCache("thread:u:c", ["new"], { sealed: true });
  assert.equal(await cache.readDeviceCache("thread:u:c", { sealed: true }), null);
  await release();
  assert.equal(storage.store.get(name), 'za1:["new"]');
});
