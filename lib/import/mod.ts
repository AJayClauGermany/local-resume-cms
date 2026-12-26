/** Import a resume made with other tool */
import type { BlockRegistry } from "../blocks.ts";
import { findExamples, removeExamples } from "../examples.ts";
import { convert } from "./convert.ts";
import { readSource } from "./formats.ts";
import { writeImport, type ImportResult } from "./write.ts";

export { SUPPORTED } from "./formats.ts";

export interface ImportOptions {
  src: string;
  registry: Pick<BlockRegistry, "blocks" | "libraries">;
  /** Only tell what would be done */
  dryRun?: boolean;
  /** Delete the example files that weren't edited */
  replaceExamples?: boolean;
}

export function importResume(
  name: string,
  content: Uint8Array,
  { src, registry, dryRun, replaceExamples }: ImportOptions,
): ImportResult & { removed: string[] } {
  // It fails here if the file isn't valid, before changing anything
  const converted = convert(readSource(name, content));
  const examples = replaceExamples ? findExamples(src) : [];
  const options = { src, registry, ignore: new Set(examples) };
  const result = writeImport(converted, { ...options, dryRun: true });

  if (!dryRun) {
    if (examples.length) {
      removeExamples(src);
    }
    writeImport(converted, options);
  }

  return { ...result, removed: examples };
}
