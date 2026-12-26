/**
 * Private values (phone, email…) live in src/private/data.yml, which Git ignores.
 * Content that is stored in Git refers to them by name: `$private.email`.
 * They are replaced only when a page is rendered.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse } from "deno-std/yaml/parse.js";
import { FOLDERS, places, PRIVATE_DIR } from "./content.ts";
import type { Data } from "./resolve.ts";
import { toYaml } from "./yaml.ts";

export type PrivateValues = Record<string, string>;

export const PRIVATE_FILE = `${PRIVATE_DIR}/data.yml`;

const REFERENCE = /\$private\.([\w-]+)/g;

export function reference(name: string): string {
  return `$private.${name}`;
}

/** "LinkedIn email" => "LinkedIn_email", because references can't have spaces */
export function privateName(text: string): string {
  return text.trim().replace(/[^\w-]+/g, "_");
}

export function readPrivate(src: string, file = PRIVATE_FILE): PrivateValues {
  const path = join(src, file);

  if (!existsSync(path)) {
    return {};
  }

  const { values } = (parse(readFileSync(path, "utf8")) ?? {}) as Data;
  return Object.fromEntries(
    Object.entries(values ?? {})
      .filter(([, value]) => value !== null && value !== "")
      .map(([name, value]) => [name, String(value)]),
  );
}

export function writePrivate(src: string, values: PrivateValues, file = PRIVATE_FILE) {
  const path = join(src, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, toYaml({ values }));
}

const SNAPSHOTS = `${PRIVATE_DIR}/sent-values`;

/** The values at the time a resume was sent */
export function snapshotFile(sentName: string): string {
  return `${SNAPSHOTS}/${sentName}.yml`;
}

/** Copy the data with the references replaced. The names without a value are added to `missing` */
export function fillPrivate<T>(value: T, values: PrivateValues, missing = new Set<string>()): T {
  return mapStrings(value, (text) =>
    text.replace(REFERENCE, (_, name) => {
      if (!Object.hasOwn(values, name)) {
        missing.add(name);
        return "";
      }
      return values[name];
    }),
  ) as T;
}

/** Names of the private values used anywhere in the data */
export function findReferences(value: unknown): Set<string> {
  const names = new Set<string>();
  mapStrings(value, (text) => {
    for (const [, name] of text.matchAll(REFERENCE)) {
      names.add(name);
    }
    return text;
  });
  return names;
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === "string") {
    return fn(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => mapStrings(item, fn));
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, fn)]));
  }
  return value;
}

/** Names of the private values used in the content files */
export function contentReferences(src: string): Set<string> {
  const names = new Set<string>();

  for (const folder of ["_data", ...FOLDERS.flatMap(places)]) {
    const dir = join(src, folder);
    const files = existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]) : [];
    for (const file of files.filter((file) => /\.ya?ml$/.test(file))) {
      findReferences(readFileSync(join(dir, file), "utf8")).forEach((name) => names.add(name));
    }
  }

  return names;
}

export interface Leak {
  file: string;
  /** Name of the private value, never the value itself */
  name: string;
}

/**
 * Find private values pasted in files that Git stores, or would store.
 * It only looks at the current files, not at the history.
 */
export function findLeaks(root: string, files = gitFiles(root)): Leak[] {
  const src = join(root, "src");
  const snapshots = join(src, SNAPSHOTS);
  const sources = [
    PRIVATE_FILE,
    ...(existsSync(snapshots) ? readdirSync(snapshots) : [])
      .filter((file) => file.endsWith(".yml"))
      .map((file) => `${SNAPSHOTS}/${file}`),
  ];
  const patterns = new Map<string, { name: string; pattern: RegExp }>();

  for (const source of sources) {
    for (const [name, value] of Object.entries(readPrivate(src, source))) {
      // Shorter values would match by chance
      if (value.trim().length >= 5) {
        patterns.set(`${name}:${value}`, { name, pattern: leakPattern(value.trim()) });
      }
    }
  }

  if (!patterns.size) {
    return [];
  }

  return files.flatMap((file) => {
    const path = join(root, file);
    // Deleted files, and links to folders, are listed too
    const text = statSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, "utf8") : "";
    const names = [...patterns.values()].filter(({ pattern }) => pattern.test(text));
    return [...new Set(names.map(({ name }) => name))].map((name) => ({ file, name }));
  });
}

function leakPattern(value: string): RegExp {
  // Phone numbers can be written with other separators
  if (/^\+?[\d ()./-]+$/.test(value) && value.replace(/\D/g, "").length >= 6) {
    const digits = [...value.replace(/\D/g, "")].join("[ ()./-]*");
    return new RegExp(`(?<!\\d)${digits}(?!\\d)`);
  }
  return new RegExp(RegExp.escape(value), "i");
}

/** Tracked files and new ones, without the ignored */
function gitFiles(root: string): string[] {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  })
    .split("\0")
    .filter(Boolean);
}
