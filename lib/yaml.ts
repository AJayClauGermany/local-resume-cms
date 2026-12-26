import { stringify } from "deno-std/yaml/stringify.js";
import type { Data } from "./resolve.ts";

/**
 * Remove empty values in place, so a form saved with blank fields doesn't add
 * noise to the file (and to the Git diffs).
 */
export function tidy(data: Data): Data {
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      data[key] = value.map(tidyItem).filter((item) => !isEmpty(item));
    } else {
      data[key] = tidyItem(value);
    }

    if (isEmpty(data[key])) {
      delete data[key];
    }
  }

  return data;
}

function tidyItem(value: unknown): unknown {
  return isPlainObject(value) ? tidy(value) : value;
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && !value.length) ||
    (isPlainObject(value) && !Object.keys(value).length)
  );
}

function isPlainObject(value: unknown): value is Data {
  return !!value && Object.getPrototypeOf(value) === Object.prototype;
}

export function toYaml(data: Data): string {
  return stringify(plainDates(data));
}

/** Store dates as 2026-01-31 instead of full timestamps */
function plainDates(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (Array.isArray(value)) {
    return value.map(plainDates);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, plainDates(item)]),
    );
  }
  return value;
}
