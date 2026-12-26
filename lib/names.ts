import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Data } from "./resolve.ts";

export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
}

/** Name (without extension) of a YAML file that doesn't exist yet: acme, acme-2, acme-3… */
export function uniqueName(dir: string, text: string): string {
  const base = slug(text) || "untitled";
  let name = base;

  for (let i = 2; existsSync(join(dir, `${name}.yml`)); i++) {
    name = `${base}-${i}`;
  }

  return name;
}

/** "{company}-{role}" => "Acme-Engineer" */
export function fillPattern(pattern: string, data: Data): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key) => String(data[key] ?? ""));
}
