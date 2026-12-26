/** Small conversions shared by all formats */
import { stringToDocument } from "@lumeland/core/utils/dom.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PRESENT = /^(present|current|currently|now|today|ongoing)$/i;

export interface Period {
  start?: string;
  end?: string;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

/**
 * "2021", "2021-03-15", "Mar 2021", "March 15, 2021", "03/2021" => "2021-03".
 * Returns an empty string for "present" and other texts unchanged.
 */
export function toDate(value: unknown): string {
  const date = value instanceof Date ? value.toISOString().slice(0, 10) : text(value);

  if (!date || PRESENT.test(date)) {
    return "";
  }

  const iso = date.match(/^(\d{4})(?:-(0?[1-9]|1[0-2])(?:-\d{1,2}(?:T.*)?)?)?$/);
  if (iso) {
    return join(iso[1], iso[2]);
  }
  const numeric = date.match(/^(0?[1-9]|1[0-2])[/.](\d{4})$/);
  if (numeric) {
    return join(numeric[2], numeric[1]);
  }
  const named = date.match(/^([a-z]{3})[a-z]*\.?(?:\s+\d{1,2},?)?,?\s+(\d{4})$/i);
  const month = MONTHS.indexOf(named?.[1].toLowerCase() ?? "") + 1;
  return named && month ? join(named[2], String(month)) : date;
}

function join(year: string, month?: string): string {
  return month ? `${year}-${month.padStart(2, "0")}` : year;
}

export function isDate(value: string): boolean {
  return /^\d{4}(-\d{2})?$/.test(value);
}

/** "March 2022 - Present". A single date is the end, because a start alone means that it's ongoing */
export function toPeriod(value: unknown): Period {
  const range = text(value);
  const parts =
    range.match(/^(\d{4})\s*[-–—]\s*(\d{4})$/)?.slice(1) ?? range.split(/\s+(?:[-–—]|to)\s+|\s*[–—]\s*/);

  if (parts.length === 2) {
    return { start: toDate(parts[0]), end: toDate(parts[1]) };
  }
  return { end: toDate(range) };
}

export function isUrl(value: string): boolean {
  return /^(https?:\/\/|mailto:)\S+$/i.test(value) && URL.canParse(value);
}

/** Split a Markdown text in its paragraphs and its list items */
export function splitBullets(value: string): { paragraphs: string[]; bullets: string[] } {
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  let current: string[] | undefined;

  for (const line of value.split(/\r\n?|\n/)) {
    const bullet = line.match(/^\s*(?:[-*+•▪◦‣]|\d+[.)])\s+(.*)$/);

    if (bullet) {
      bullets.push(bullet[1].trim());
      current = bullets;
    } else if (!line.trim()) {
      current = undefined;
    } else if (current) {
      current[current.length - 1] += ` ${line.trim()}`;
    } else {
      paragraphs.push(line.trim());
      current = paragraphs;
    }
  }

  return { paragraphs, bullets };
}

/** Remove the Markdown for the fields that are printed as they are */
export function plain(value: string): string {
  return value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, "$1")
    .replace(/(?<![\w_])_(?=\S)([^_]+?)(?<=\S)_(?![\w_])/g, "$1");
}

/** Markdown allows HTML, but an imported file must not be able to add it to the pages */
export function safeMarkdown(value: string): string {
  return value
    .replace(/<(?=[a-z/!?])/gi, "\\<")
    .replace(/\]\(\s*(?!https?:|mailto:)[^)]*\)/gi, "]");
}

/** The rich text of Reactive Resume */
export function htmlToMarkdown(html: string): string {
  if (!/<[a-z][^>]*>/i.test(html)) {
    return html.trim();
  }

  const { body } = stringToDocument(`<!doctype html><html><body>${html}</body></html>`);
  return blocks(body)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const BLOCKS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE"]);

function blocks(node: Node): string[] {
  const lines: string[] = [];
  let line = "";
  const flush = () => {
    if (line.trim()) {
      lines.push(line.replace(/\s+/g, " ").trim(), "");
    }
    line = "";
  };

  for (const child of node.childNodes) {
    const name = child.nodeName.toUpperCase();

    if (name === "UL" || name === "OL") {
      flush();
      for (const item of child.childNodes) {
        if (item.nodeName.toUpperCase() === "LI") {
          // Nested lists become items of the same list
          const [first = "", ...rest] = blocks(item).filter(Boolean);
          lines.push(`- ${first}`, ...rest.map((text) => (text.startsWith("- ") ? text : `  ${text}`)));
        }
      }
      lines.push("");
    } else if (BLOCKS.has(name)) {
      flush();
      lines.push(...blocks(child));
    } else {
      line += inline(child);
    }
  }

  flush();
  return lines;
}

function inline(node: Node): string {
  if (node.nodeType === 3) {
    return node.textContent ?? "";
  }
  if (node.nodeType !== 1) {
    return "";
  }

  const name = node.nodeName.toUpperCase();
  const content = [...node.childNodes].map(inline).join("");

  if (name === "BR") {
    return " ";
  }
  if (name === "SCRIPT" || name === "STYLE" || !content.trim()) {
    return name === "SCRIPT" || name === "STYLE" ? "" : content;
  }
  if (name === "STRONG" || name === "B") {
    return `**${content.trim()}**${content.endsWith(" ") ? " " : ""}`;
  }
  if (name === "EM" || name === "I") {
    return `*${content.trim()}*${content.endsWith(" ") ? " " : ""}`;
  }
  if (name === "A") {
    const href = (node as Element).getAttribute("href") ?? "";
    return isUrl(href) ? `[${content}](${href})` : content;
  }
  return content;
}
