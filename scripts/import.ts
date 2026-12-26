/** `npm run import -- <file>` */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadBlocks } from "../lib/blocks.ts";
import { migrate } from "../lib/content.ts";
import { findExamples, removeExamples } from "../lib/examples.ts";
import { importResume, SUPPORTED } from "../lib/import/mod.ts";
import { PRIVATE_FILE } from "../lib/private.ts";

const src = fileURLToPath(new URL("../src", import.meta.url));

function print(title: string, items: string[]) {
  if (items.length) {
    console.log(`\n${title}\n${items.map((item) => `  ${item}`).join("\n")}`);
  }
}

migrate(src);

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, "remove-examples": { type: "boolean" } },
  });
  const dryRun = values["dry-run"];
  const replaceExamples = values["remove-examples"];
  const [file] = positionals;

  if (file) {
    const registry = await loadBlocks(join(src, "_components"));
    const result = importResume(basename(file), readFileSync(file), { src, registry, dryRun, replaceExamples });

    console.log(`${result.format}: ${dryRun ? "this would be done" : "imported"}`);
    print("Files in src/", result.files);
    print("Already in the library, not changed", result.existing);
    print(`Stored in src/${PRIVATE_FILE}, out of Git`, result.privateNames.map((name) => `$private.${name}`));
    print("Example files removed", result.removed);
    print("Please check", result.notes);

    if (!replaceExamples && findExamples(src).length) {
      console.log("\nThe example content is still here. Remove it with: npm run import -- --remove-examples");
    }
  } else if (replaceExamples) {
    print("Example files removed", dryRun ? findExamples(src) : removeExamples(src));
  } else {
    console.log(`Usage: npm run import -- <file> [--dry-run] [--remove-examples]\n\nFormats: ${SUPPORTED}.`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
