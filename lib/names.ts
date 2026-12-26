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

/**
 * Name (without extension) of a YAML file that doesn't exist yet: acme, acme-2, acme-3…
 * Pass a folder, or a function to know if a name is taken.
 */
export function uniqueName(where: string | ((name: string) => boolean), text: string): string {
  const exists =
    typeof where === "string" ? (name: string) => existsSync(join(where, `${name}.yml`)) : where;
  const base = slug(text) || "untitled";
  let name = base;

  for (let i = 2; exists(name); i++) {
    name = `${base}-${i}`;
  }

  return name;
}

/** "{company}-{role}" => "Acme-Engineer" */
export function fillPattern(pattern: string, data: Data): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key) => String(data[key] ?? ""));
}
