/**
 * Turns a resume file (which only references reusable entries) into the final
 * data to print: entries picked, filtered by focus and sorted.
 *
 * The output is plain data, so it can be stored as it is to remember exactly
 * what was sent to a company.
 */
import type { Block } from "./blocks.ts";

// deno-lint-ignore no-explicit-any
export type Data = Record<string, any>;

export interface ResolvedBlock extends Data {
  type: string;
  items?: Data[];
}

export interface ResolveOptions {
  blocks: Map<string, Pick<Block, "type" | "library">>;
  /** { experience: { "acme-engineer": {...} }, ... } */
  library: Record<string, Record<string, Data> | undefined>;
}

export function resolveBlocks(
  resume: { focus?: string[]; blocks?: Data[] },
  { blocks, library }: ResolveOptions,
): ResolvedBlock[] {
  const focus = normalizeTags(resume.focus);

  return (resume.blocks ?? [])
    .filter((block) => !block.hidden)
    .map((block) => {
      const { hidden: _hidden, only, limit, ...options } = block;
      const resolved = applyFocus(options, focus) as ResolvedBlock;
      const source = blocks.get(block.type)?.library;

      if (source) {
        resolved.items = pickEntries(library[source] ?? {}, focus, only, limit);
      }

      return resolved;
    });
}

function pickEntries(
  entries: Record<string, Data>,
  focus: Set<string>,
  only?: string[],
  limit?: number,
): Data[] {
  // An explicit selection always wins: the order is kept and the tags of the
  // entry are ignored (but not the tags of its highlights)
  const picked = only?.length
    ? only.filter((id) => entries[id]).map((id) => ({ id, ...entries[id] }))
    : Object.entries(entries)
        .map(([id, entry]): Data => ({ id, ...entry }))
        .filter((entry) => inFocus(entry, focus))
        .sort(compareEntries);

  return picked
    .slice(0, limit && limit > 0 ? limit : undefined)
    .map((entry) => applyFocus(entry, focus) as Data);
}

/** Remove, at any depth, the list items whose tags don't match the focus */
function applyFocus(value: unknown, focus: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.filter((item) => inFocus(item, focus)).map((item) => applyFocus(item, focus));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, applyFocus(item, focus)]),
    );
  }

  return value;
}

/** No focus means everything. No tags means "always relevant" */
function inFocus(item: unknown, focus: Set<string>): boolean {
  if (!focus.size || !isPlainObject(item)) {
    return true;
  }
  const tags = normalizeTags(item.tags);
  return !tags.size || [...tags].some((tag) => focus.has(tag));
}

function normalizeTags(tags: unknown): Set<string> {
  return new Set(
    Array.isArray(tags) ? tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean) : [],
  );
}

/**
 * Manual `order` first, then the most recent. An entry with a start
 * but without an end is still ongoing, so it goes before the finished ones.
 */
function compareEntries(a: Data, b: Data): number {
  const order = (a.order ?? Infinity) - (b.order ?? Infinity);
  if (order) {
    return order; // NaN (both Infinity) is falsy
  }
  return (
    compareText(endKey(b), endKey(a)) ||
    compareText(dateKey(b.start), dateKey(a.start)) ||
    compareText(a.id, b.id)
  );
}

function endKey(entry: Data): string {
  return dateKey(entry.end ?? entry.date) || (entry.start ? "9999" : "");
}

function dateKey(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return value === undefined || value === null ? "" : String(value);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPlainObject(value: unknown): value is Data {
  return typeof value === "object" && value !== null && !(value instanceof Date);
}
