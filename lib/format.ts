/** Template filters. Available in any engine, for example `filters.range(item)` in Pug */
import type Site from "@lumeland/core/site.ts";

/** The dates of an entry. Each one accepts the same as formatDate() */
export interface Dates {
  start?: unknown;
  end?: unknown;
  date?: unknown;
}

/** Accepts 2024, "2024", "2024-03", "2024-03-15" or a Date */
export function formatDate(value: unknown, lang = "en"): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  const match = text.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);

  if (!match) {
    return text; // Free text, like "Summer 2020"
  }

  const [, year, month, day] = match;
  if (!month) {
    return year;
  }

  return new Date(Date.UTC(+year, +month - 1, +(day ?? 1))).toLocaleDateString(lang, {
    year: "numeric",
    month: "short",
    day: day ? "numeric" : undefined,
    timeZone: "UTC", // Dates have no time: never shift them to the local timezone
  });
}

/** "Mar 2021 – Present" */
export function formatRange({ start, end, date }: Dates, present = "Present", lang = "en"): string {
  if (!start || start === end) {
    return formatDate(end ?? date, lang);
  }
  return `${formatDate(start, lang)} – ${end ? formatDate(end, lang) : present}`;
}

/** "https://www.example.com/me/" => "example.com/me" */
export function shortUrl(url = ""): string {
  return url.replace(/^(https?:\/\/|mailto:|tel:)(www\.)?/, "").replace(/\/$/, "");
}

/** Make a text safe to use inside HTML */
export function escape(text: string): string {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatters() {
  return (site: Site) => {
    site.filter("day", (value: unknown, lang?: string) => formatDate(value, lang));
    site.filter("range", (item: Dates, present?: string, lang?: string) =>
      formatRange(item, present, lang),
    );
    site.filter("shortUrl", shortUrl);
  };
}

declare global {
  namespace Lume {
    export interface Helpers {
      day: (value: unknown, lang?: string) => string;
      range: (item: Dates, present?: string, lang?: string) => string;
      shortUrl: (url?: string) => string;
    }
  }
}
