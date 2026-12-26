/** The example content that comes with the project, to replace it with yours */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** { file: hash }, relative to the src folder. Updated by scripts/update-examples.ts */
export const MANIFEST = fileURLToPath(new URL("./examples.json", import.meta.url));

export function hashFile(path: string): string {
  // Git can change the line endings
  const content = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

/** The files that weren't edited: the others are already yours */
export function findExamples(src: string): string[] {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<string, string>;

  return Object.entries(manifest)
    .filter(([file, hash]) => existsSync(join(src, file)) && hashFile(join(src, file)) === hash)
    .map(([file]) => file);
}

export function removeExamples(src: string): string[] {
  const files = findExamples(src);
  files.forEach((file) => rmSync(join(src, file)));
  return files;
}
