/** Runs after `npm install`: store the scripts that LumeCMS loads from a CDN, to work offline */
import { findCdnFiles, readCdnFile } from "../lib/cdn.ts";

for (const file of findCdnFiles()) {
  try {
    if (!(await readCdnFile(file))) {
      console.warn(`Not found: ${file}`);
    }
  } catch (error) {
    // Not fatal: it will be tried again the first time that the CMS needs it
    console.warn(`Couldn't download ${file}: ${(error as Error).message}`);
  }
}
