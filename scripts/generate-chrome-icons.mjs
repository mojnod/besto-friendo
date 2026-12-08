import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const originals = fileURLToPath(new URL("../assets/icons/octicons/", import.meta.url));
const output = path.join(originals, "medium");
const targetWeight = 2;
// Render sizes match MainTabBar and HeaderContent. Original Library strokes are 1.652 units.
const outlines = [
  ["home", 26, 1.5], ["people", 24, 1.5], ["library", 20, 1.652],
  ["search", 24, 1.5], ["person", 26, 1.5], ["bell", 24, 1.5],
];
const check = process.argv.includes("--check");
if (!check) fs.mkdirSync(output, { recursive: true });

for (const [name, size, nativeWeight] of outlines) {
  const file = `${name}-24.svg`;
  // Padding by half the added stroke prevents clipping while preserving apparent size.
  const addedStroke = Number(((24 * targetWeight - size * nativeWeight) / (size - targetWeight)).toFixed(3));
  const padding = addedStroke / 2;
  const viewBox = `${-padding} ${-padding} ${24 + addedStroke} ${24 + addedStroke}`;
  const source = fs.readFileSync(path.join(originals, file), "utf8").trim();
  if (!source.includes('viewBox="0 0 24 24"') || !source.includes("<path ")) throw new Error(`Unexpected source: ${file}`);
  const svg = source.replace('viewBox="0 0 24 24"', `viewBox="${viewBox}"`)
    .replaceAll("<path ", `<path fill="#000000" stroke="#000000" stroke-width="${addedStroke}" stroke-linejoin="round" stroke-linecap="round" `);
  const generated = `<!-- Derived from ../${file}; regenerate with node scripts/generate-chrome-icons.mjs -->\n${svg}\n`;
  const destination = path.join(output, file);
  if (check) {
    if (fs.readFileSync(destination, "utf8").replaceAll("\r\n", "\n") !== generated) throw new Error(`Regenerate ${file}`);
  } else fs.writeFileSync(destination, generated);
}
process.stdout.write(`${check ? "Checked" : "Generated"} ${outlines.length} medium-weight chrome icons (~${targetWeight}dp).\n`);
