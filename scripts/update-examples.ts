/** Development only: run it after changing the example content */
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashFile, MANIFEST } from "../lib/examples.ts";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = ["_data/library", "applications", "resumes", "sent"]
  .flatMap((dir) => (readdirSync(join(src, dir), { recursive: true }) as string[]).map((file) => `${dir}/${file.replaceAll("\\", "/")}`))
  .concat("_data/profile.yml")
  .filter((file) => file.endsWith(".yml"))
  .sort();

writeFileSync(
  MANIFEST,
  `${JSON.stringify(Object.fromEntries(files.map((file) => [file, hashFile(join(src, file))])), null, 2)}\n`,
);
