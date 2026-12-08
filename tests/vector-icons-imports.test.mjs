import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Importing a family from the package root (`import { Octicons } from "@expo/vector-icons"`) pulls in every icon
// family the package has, each with its font file: about 7.6 MB of assets the app never draws, in every update and in
// the install. Each family comes from its own module (`@expo/vector-icons/Octicons`).
function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

test("no file imports icons from the root of @expo/vector-icons", () => {
  const offenders = sources("src").filter((file) => /from\s+["']@expo\/vector-icons["']/.test(fs.readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("interface icons use Octicons, with Ionicons reserved for the shared brand-logo renderer", () => {
  const offenders = [];
  for (const file of sources("src")) {
    for (const match of fs.readFileSync(file, "utf8").matchAll(/from\s+["']@expo\/vector-icons\/([^"']+)["']/g)) {
      if (match[1] !== "Octicons" && !(match[1] === "Ionicons" && file.replaceAll("\\", "/") === "src/design/ui.tsx")) offenders.push(`${file}: ${match[1]}`);
    }
  }
  assert.deepEqual(offenders, []);
});
