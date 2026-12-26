/**
 * Block discovery.
 *
 * A block is a Lume component (any template engine) that also exports a `block`
 * object describing the form to show in the CMS. In template files that object
 * lives in the front matter; in JS/TS files it is a named export.
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import loadModule from "@lumeland/core/loaders/module.ts";
import loadText from "@lumeland/core/loaders/text.ts";

export type Field = Lume.CMS.Field;

/** A folder of reusable entries (one YAML file each) in src/_data/library/ */
export interface Library {
  name: string;
  label?: string;
  description?: string;
  icon?: string;
  /** Pattern for the name of new files, e.g. "{organization}-{role}" */
  filename?: string;
  /** Form for each entry. Omit it to reuse a library defined by another block */
  fields?: Field[];
}

/** What a block file exports as `block` */
export interface BlockDefinition {
  label?: string;
  description?: string;
  /** The library that feeds this block. Its entries arrive as `items` */
  library?: string | Library;
  /** Per-resume options, shown when the block is added to a resume */
  fields?: Field[];
}

/** The values every block template receives, on top of its own fields */
// deno-lint-ignore no-explicit-any
export type BlockProps<Options = Record<string, any>, Item = Record<string, any>> = Options & {
  type: string;
  /** Entries of the block's library, already filtered and sorted */
  items: Item[];
  /** Content of src/_data/profile.yml */
  // deno-lint-ignore no-explicit-any
  profile: Record<string, any>;
};

export interface Block {
  /** The name used in the YAML files: `type: experience` */
  type: string;
  label: string;
  description?: string;
  library?: string;
  fields: Field[];
  /** Folder in _components where it was found: "blocks" or "custom" */
  folder: string;
  file: string;
}

export interface BlockRegistry {
  blocks: Map<string, Block>;
  libraries: Map<string, Library>;
  errors: string[];
}

const MODULES = new Set([".js", ".ts", ".jsx", ".tsx"]);

/** Names managed by the system, so blocks can't use them for their own fields */
const RESERVED = new Set(["type", "hidden", "only", "limit", "items", "profile"]);

/**
 * Load all blocks. Later folders win, so a block in `custom` replaces
 * the predefined block with the same name.
 */
export async function loadBlocks(
  componentsDir: string,
  folders: string[] = ["blocks", "custom"],
): Promise<BlockRegistry> {
  const registry: BlockRegistry = { blocks: new Map(), libraries: new Map(), errors: [] };

  for (const folder of folders) {
    for (const { type, file } of findBlockFiles(join(componentsDir, folder))) {
      try {
        const load = MODULES.has(extname(file)) ? loadModule : loadText;
        const { block = {} } = (await load(file)) as { block?: BlockDefinition };
        addBlock(registry, type, folder, file, block);
      } catch (error) {
        // A broken block must not take the whole CMS down
        registry.errors.push(`Block "${type}" was skipped (${file}): ${(error as Error).message}`);
      }
    }
  }

  for (const block of registry.blocks.values()) {
    if (block.library && !registry.libraries.has(block.library)) {
      registry.errors.push(
        `Block "${block.type}" uses the library "${block.library}", but no block defines its fields`,
      );
      registry.blocks.delete(block.type);
    }
  }

  return registry;
}

function addBlock(
  registry: BlockRegistry,
  type: string,
  folder: string,
  file: string,
  definition: BlockDefinition,
) {
  const fields = definition.fields ?? [];

  for (const field of fields) {
    const name = typeof field === "string" ? field.split(":")[0].trim() : field.name;
    if (RESERVED.has(name)) {
      throw new Error(`"${name}" is a reserved field name, please choose another one`);
    }
  }

  const { library } = definition;

  if (typeof library === "object") {
    if (!library.name) {
      throw new Error("The library needs a name");
    }
    if (library.fields) {
      registry.libraries.set(library.name, library);
    }
  }

  registry.blocks.set(type, {
    type,
    label: definition.label ?? labelize(type),
    description: definition.description,
    library: typeof library === "object" ? library.name : library,
    fields,
    folder,
    file,
  });
}

/** Same rules as Lume components: `name.ext` or `name/comp.ext`, ignoring _ and . */
function* findBlockFiles(dir: string): Generator<{ type: string; file: string }> {
  if (!existsSync(dir)) {
    return;
  }

  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  for (const entry of entries) {
    if (/^[._]/.test(entry.name) || entry.name.endsWith(".md")) {
      continue;
    }

    if (entry.isDirectory()) {
      const comp = readdirSync(join(dir, entry.name)).find((name) => name.startsWith("comp."));
      if (comp) {
        yield { type: entry.name.toLowerCase(), file: join(dir, entry.name, comp) };
      }
      continue;
    }

    yield {
      type: basename(entry.name, extname(entry.name)).toLowerCase(),
      file: join(dir, entry.name),
    };
  }
}

/** "key-numbers" => "Key numbers" */
export function labelize(slug: string): string {
  const text = slug.replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Everything the CMS depends on. If it changes, the forms have to be rebuilt */
export function fingerprint({ blocks, libraries, errors }: BlockRegistry): string {
  return JSON.stringify([[...blocks.values()], [...libraries.values()], errors]);
}
