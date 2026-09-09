import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cliRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(
  cliRoot,
  "../backend/src/services/packaging-exclusions.service.ts",
);
const target = path.join(cliRoot, "services", "packaging-exclusions.ts");

const header = `/**
 * GENERATED from backend/src/services/packaging-exclusions.service.ts
 * Run: node scripts/sync-packaging-exclusions.mjs
 *
 */

`;

const sourceText = fs.readFileSync(source, "utf8");
const withoutHeader = sourceText.replace(/^\/\*\*[\s\S]*?\*\/\r?\n/, "");
fs.writeFileSync(target, `${header}${withoutHeader}`);
console.log(`Synced packaging exclusions → ${path.relative(cliRoot, target)}`);
