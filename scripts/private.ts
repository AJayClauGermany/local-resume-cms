/** `npm run private`: check the private values without showing them. Safe to run by an AI agent */
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { contentReferences, findLeaks, PRIVATE_FILE, readPrivate } from "../lib/private.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "src");
const names = Object.keys(readPrivate(src));
const missing = [...contentReferences(src)].filter((name) => !names.includes(name));

console.log(`Available: ${names.map((name) => `$private.${name}`).join(", ") || "none"}`);

if (missing.length) {
  console.log(`Used, but without a value in src/${PRIVATE_FILE}: ${missing.join(", ")}`);
}

const leaks = findLeaks(root);

if (leaks.length) {
  console.error("\nThese files contain private values, and Git doesn't ignore them:");
  leaks.forEach(({ file, name }) => console.error(`  ${file} → replace it with $private.${name}`));
  process.exitCode = 1;
} else {
  console.log("No private values found in the files stored in Git.");
}
