/** Stores an imported resume. It only adds files, or completes the empty fields of the profile */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse } from "deno-std/yaml/parse.js";
import type { BlockRegistry } from "../blocks.ts";
import { places } from "../content.ts";
import { fillPattern, slug, uniqueName } from "../names.ts";
import { fillPrivate, readPrivate, reference, writePrivate, type PrivateValues } from "../private.ts";
import type { Data } from "../resolve.ts";
import { tidy, toYaml } from "../yaml.ts";
import type { Converted } from "./convert.ts";

export interface ImportResult {
  format: string;
  /** Name of the new resume */
  resume: string;
  /** New or changed files, relative to the src folder */
  files: string[];
  /** Entries that were already in the library */
  existing: string[];
  /** Names of the new private values */
  privateNames: string[];
  notes: string[];
}

export interface WriteOptions {
  src: string;
  registry: Pick<BlockRegistry, "blocks" | "libraries">;
  /** Only calculate the result */
  dryRun?: boolean;
  /** Files to be deleted, so act as if they don't exist */
  ignore?: Set<string>;
}

export function writeImport(
  { source, profile, contact, entries, blocks, notes }: Converted,
  { src, registry, dryRun = false, ignore = new Set() }: WriteOptions,
): ImportResult {
  const output = new Map<string, Data>();
  const existing: string[] = [];
  const messages = [...notes];
  const has = (path: string) => !ignore.has(path) && existsSync(join(src, path));
  const read = (path: string): Data =>
    has(path) ? ((parse(readFileSync(join(src, path), "utf8")) as Data) ?? {}) : {};
  const free = (dir: string, text: string) =>
    uniqueName(
      (name) => places(dir).some((dir) => has(`${dir}/${name}.yml`)) || output.has(`${dir}/${name}.yml`),
      text,
    );

  // The library
  const ids = new Map<string, { visible: string[]; all: number }>();

  for (const { library, data, hidden } of entries) {
    const definition = registry.libraries.get(library);

    if (!definition) {
      messages.push(`There is no block to store "${library}", so it wasn't imported.`);
      continue;
    }

    const dir = `_data/library/${library}`;
    const base = slug(fillPattern(definition.filename ?? "{name}", data)) || "untitled";
    const same = findSame(base, data, (name) => (has(`${dir}/${name}.yml`) ? read(`${dir}/${name}.yml`) : undefined));
    const id = same ?? free(dir, base);

    if (same) {
      existing.push(`${dir}/${same}.yml`);
    } else {
      output.set(`${dir}/${id}.yml`, data);
    }

    const group = ids.get(library) ?? { visible: [], all: 0 };
    group.all++;
    if (!hidden && !group.visible.includes(id)) {
      group.visible.push(id);
    }
    ids.set(library, group);
  }

  // The profile: keep what's there. The differences are stored in the new resume
  const current = read("_data/profile.yml");
  const values = readPrivate(src);
  const added: PrivateValues = {};
  const next: Data = { ...current };
  const own: Data = {};
  const known = fillPrivate(current, values);

  next.name ||= profile.name;
  if (current.name && profile.name && current.name !== profile.name) {
    messages.push(`The name in your profile was kept. The file has "${profile.name}".`);
  }

  const headline = current.headline && current.headline !== profile.headline ? profile.headline : "";
  next.headline ||= profile.headline;

  for (const [key, value] of Object.entries(contact)) {
    // Use the value if it's already stored with any name
    const all = { ...values, ...added };
    const stored = Object.keys(all).find((name) => all[name] === value);

    if (!value || known[key] === value) {
      continue;
    }

    const isFirst = !known[key];
    let name = stored ?? (isFirst && !values[key] ? key : `${key}_${source.id}`);
    for (let i = 2; !stored && Object.hasOwn(all, name); i++) {
      name = `${key}_${source.id}_${i}`;
    }
    if (!stored) {
      added[name] = value;
    }
    (isFirst ? next : own)[key] = reference(name);
  }

  if (known.location && profile.location && known.location !== profile.location) {
    own.location = profile.location;
  }
  next.location ||= profile.location;

  const urls = new Set((current.links ?? []).map((link: Data) => normalizeUrl(link.url)));
  next.links = [...(current.links ?? []), ...profile.links.filter(({ url }) => !urls.has(normalizeUrl(url)))];

  if (toYaml(tidy(next)) !== toYaml(tidy(current))) {
    output.set("_data/profile.yml", next);
  }

  // The resume. If the library has more entries, choose the ones of this file
  const resume = free("resumes", `imported-from-${source.label}`);
  const resumeBlocks = blocks.flatMap(({ library, hidden, ...block }) => {
    if (!registry.blocks.has(block.type)) {
      messages.push(`There is no block "${block.type}", so that section isn't in the new resume.`);
      return [];
    }
    if (block.type === "headline" && headline) {
      block.headline = headline;
    }
    if (library) {
      const group = ids.get(library);
      if (!group) {
        return [];
      }
      const { visible, all } = group;
      const others = libraryFiles(src, library).some(
        (file) => has(`_data/library/${library}/${file}`) && !visible.includes(file.slice(0, -4)),
      );
      if (visible.length < all || others) {
        block.only = visible;
      }
      // An empty selection would show everything
      hidden ||= !visible.length;
    }
    return [hidden ? { ...block, hidden } : block];
  });

  output.set(
    `resumes/${resume}.yml`,
    tidy({ title: `Imported from ${source.label}`, blocks: resumeBlocks, contact: own }),
  );

  if (!dryRun) {
    for (const [path, data] of output) {
      mkdirSync(dirname(join(src, path)), { recursive: true });
      writeFileSync(join(src, path), toYaml(data));
    }
    if (Object.keys(added).length) {
      writePrivate(src, { ...values, ...added });
    }
  }

  return {
    format: source.label,
    resume,
    files: [...output.keys()],
    existing,
    privateNames: Object.keys(added),
    notes: [...new Set(messages)],
  };
}

/** The entry with the same name and dates, to be able to import a file twice, or from two tools */
function findSame(base: string, data: Data, read: (name: string) => Data | undefined) {
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    const other = read(name);
    if (!other) {
      return;
    }
    if (["start", "date"].every((key) => String(other[key] ?? "") === String(data[key] ?? ""))) {
      return name;
    }
  }
}

function libraryFiles(src: string, library: string): string[] {
  const dir = join(src, "_data/library", library);
  return existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".yml")) : [];
}

function normalizeUrl(url = ""): string {
  return url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}
