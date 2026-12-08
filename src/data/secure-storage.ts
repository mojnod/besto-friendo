import { AESEncryptionKey, AESKeySize, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { strFromU8, strToU8 } from "fflate";
import { Platform } from "react-native";

/**
 * Encryption for what the app keeps in AsyncStorage that would let someone else in: the sign-in session (its refresh
 * token opens the account) and the saved copies of direct messages and drafts. AsyncStorage is a plain database in
 * the app's folder; anyone who copies that folder off the phone reads it. Sealed values stay there, but the key is in
 * the Android keystore (expo-secure-store), which a copy of the folder does not include.
 *
 * SecureStore itself is not used for the values: it is meant for small secrets (about 2 KB each), and a session or a
 * conversation is larger. The browser version has no keystore, so there values are kept as they are.
 *
 * A sealed value is "za1:" + base64(nonce + ciphertext + tag), AES-256-GCM with a fresh random nonce for every write.
 * The encryption runs natively (expo-crypto), off the JavaScript thread. The storage name is bound to the value as
 * associated data, so a sealed value moved to another name does not open.
 */
const KEY_NAME = "besto.storage-key.v1";
export const SEALED_PREFIX = "za1:";

export const canSeal = Platform.OS !== "web";

export function isSealed(raw: string): boolean {
  return raw.startsWith(SEALED_PREFIX);
}

// Hermes has TextEncoder; TextDecoder is not on every engine the app runs on, and fflate's is the same UTF-8.
const utf8 = (text: string): Uint8Array => typeof TextEncoder === "function" ? new TextEncoder().encode(text) : strToU8(text);
const fromUtf8 = (bytes: Uint8Array): string => typeof TextDecoder === "function" ? new TextDecoder().decode(bytes) : strFromU8(bytes);

/**
 * Base64 to bytes. AESSealedData.fromCombined is documented to take a base64 string, but on Android its native side only
 * accepts bytes and its JavaScript side passes a string through unchanged, so a string throws. 0.3.0 (build 11) passed
 * the string: no sealed value ever opened on a phone, the session was deleted on its next read, and Google sign-in could
 * not read back its own code verifier.
 */
function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let keyRequest: Promise<AESEncryptionKey> | null = null;

async function loadKey(): Promise<AESEncryptionKey> {
  const saved = await SecureStore.getItemAsync(KEY_NAME);
  if (saved) {
    // A native import failure is not proof that the saved key is gone. Replacing it would
    // permanently invalidate every session and message sealed with the original key.
    return AESEncryptionKey.import(saved, "base64");
  }
  // The first launch with sealing, or the keystore lost the key: anything sealed with the old one no longer opens (the
  // member signs in again, and caches download again).
  const fresh = await AESEncryptionKey.generate(AESKeySize.AES256);
  await SecureStore.setItemAsync(KEY_NAME, await fresh.encoded("base64"));
  return fresh;
}

/** The one key, read from the keystore once per launch. A failed read is tried again next time. */
function storageKey(): Promise<AESEncryptionKey> {
  keyRequest ??= loadKey().catch((cause: unknown) => { keyRequest = null; throw cause; });
  return keyRequest;
}

/** `text` sealed for keeping under `name`. As it is on the web. */
export async function sealValue(name: string, text: string): Promise<string> {
  if (!canSeal) return text;
  const sealed = await aesEncryptAsync(utf8(text), await storageKey(), { additionalData: utf8(name) });
  return SEALED_PREFIX + await sealed.combined("base64");
}

/**
 * The text of a value kept under `name`. A value saved before sealing comes back as it is (the caller seals it again
 * when it next writes). Null when a sealed value does not open: another key, another name, or damaged. Throws only
 * when the keystore cannot be read or its saved key cannot be imported.
 */
export async function openValue(name: string, raw: string): Promise<string | null> {
  if (!isSealed(raw)) return raw;
  if (!canSeal) return null;
  const key = await storageKey();
  try {
    const sealed = AESSealedData.fromCombined(fromBase64(raw.slice(SEALED_PREFIX.length)));
    return fromUtf8(await aesDecryptAsync(sealed, key, { output: "bytes", additionalData: utf8(name) }));
  } catch {
    return null;
  }
}
