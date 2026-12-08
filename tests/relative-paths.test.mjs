import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// tsc does not check require() paths, so a moved file can keep an asset path that no
// longer exists and only fail when Metro bundles. This checks every relative path.
test("every relative import and require in src resolves to a file", () => {
  const missing = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (fs.statSync(file).isDirectory()) { walk(file); continue; }
      if (!/\.(tsx?|jsx?)$/.test(name)) continue;
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(/(?:require\(|from\s+|import\s+)["'](\.{1,2}\/[^"']+)["']/g)) {
        const base = path.resolve(path.dirname(file), match[1]);
        const found = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, "index.ts"), path.join(base, "index.tsx")].some((candidate) => fs.existsSync(candidate));
        if (!found) missing.push(`${path.relative(".", file)} -> ${match[1]}`);
      }
    }
  };
  walk("src");
  assert.deepEqual(missing, []);
});
