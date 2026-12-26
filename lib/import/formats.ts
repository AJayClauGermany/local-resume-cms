/**
 * One adapter per format. All of them return the same shape: JSON Resume
 * (https://jsonresume.org/schema), the closest thing to a standard, plus a few
 * extras. To support another tool, add an adapter that returns it.
 */
import { parse as parseCsv } from "deno-std/csv/parse.js";
import { parse as parseYaml } from "deno-std/yaml/parse.js";
import { unzipSync } from "fflate";
import { labelize } from "../blocks.ts";
import type { Data } from "../resolve.ts";
import { htmlToMarkdown, isUrl, plain, text, toPeriod } from "./text.ts";

/** The sections that have their own block */
export const KINDS = [
  "summary",
  "work",
  "projects",
  "skills",
  "education",
  "certificates",
  "publications",
  "awards",
  "volunteer",
  "languages",
  "interests",
] as const;
export type Kind = (typeof KINDS)[number];

export interface JsonResume extends Partial<Record<Exclude<Kind, "summary">, Data[]>> {
  basics?: Data;
  references?: Data[];
}

export interface Source {
  /** Used in names: "linkedin" => `$private.email_linkedin` */
  id: string;
  /** The name of the format */
  label: string;
  resume: JsonResume;
  /** Sections without an equivalent, imported as text */
  sections?: { title: string; text: string }[];
  /** Original order and titles. The items of `sections` are identified by their title */
  layout?: { kind: Kind | "section"; title?: string; hidden?: boolean }[];
  /** What couldn't be imported */
  notes?: string[];
}

export const SUPPORTED =
  "JSON Resume, YAMLResume, RenderCV, Reactive Resume (JSON) and the ZIP file of LinkedIn's data export";

export function readSource(name: string, content: Uint8Array): Source {
  // ZIP files start with "PK"
  if (content[0] === 0x50 && content[1] === 0x4b) {
    return linkedIn(content);
  }

  const data = parse(name, new TextDecoder().decode(content));

  if (isObject(data)) {
    if (isObject(data.cv)) {
      return renderCv(data.cv);
    }
    if (isObject(data.content) && (data.content.basics || data.content.work)) {
      return yamlResume(data.content);
    }
    if (isObject(data.basics) && isObject(data.sections)) {
      return reactiveResume(data);
    }
    if (isObject(data.basics) || list(data.work).length || list(data.education).length) {
      return { id: "jsonresume", label: "JSON Resume", resume: data as JsonResume };
    }
  }

  throw new Error(`The format of "${name}" isn't supported. Use one of these: ${SUPPORTED}.`);
}

function parse(name: string, content: string): unknown {
  try {
    return JSON.parse(content);
  } catch (jsonError) {
    if (name.toLowerCase().endsWith(".json")) {
      throw new Error(`"${name}" isn't a valid JSON file: ${(jsonError as Error).message}`);
    }
  }
  try {
    return parseYaml(content);
  } catch (error) {
    throw new Error(
      `"${name}" can't be read as JSON or YAML (${(error as Error).message}). Supported formats: ${SUPPORTED}.`,
    );
  }
}

/** https://yamlresume.dev: JSON Resume with other names and the lists inside the summary */
function yamlResume({ basics, location, profiles, education, ...content }: Data): Source {
  return {
    id: "yamlresume",
    label: "YAMLResume",
    resume: {
      ...content,
      basics: { ...basics, label: basics?.headline, headline: undefined, location, profiles },
      education: list(education).map(({ degree, ...item }) => ({ studyType: degree, ...item })),
    },
  };
}

/** https://rendercv.com: sections with any title, whose type depends on their entries */
function renderCv(cv: Data): Source {
  const notes: string[] = [];
  const resume: JsonResume = {};
  const sections: NonNullable<Source["sections"]> = [];
  const layout: NonNullable<Source["layout"]> = [];
  let summary = "";

  const first = (key: string) => {
    const [value, ...others] = [cv[key]].flat().filter(Boolean);
    if (others.length) {
      notes.push(`Only the first ${key} was imported, the file has ${others.length + 1}.`);
    }
    return text(value);
  };

  for (const [key, value] of Object.entries(cv.sections ?? {})) {
    const title = /[A-Z ]/.test(key) ? key : labelize(key);
    const entries = list(value, true);

    if (!entries.length) {
      continue;
    }

    const kind = renderCvKind(title, entries);

    if (kind === "summary" && !summary) {
      summary = entries.join("\n\n");
      layout.push({ kind, title });
    } else if (kind === "section" || kind === "summary") {
      sections.push({ title, text: entries.map(renderCvText).join(isList(entries) ? "\n" : "\n\n") });
      layout.push({ kind: "section", title });
    } else {
      (resume[kind] ??= []).push(...entries.map((entry) => renderCvEntry(kind, entry as Data)));
      layout.push({ kind, title });
    }
  }

  resume.basics = {
    name: cv.name,
    label: cv.headline,
    email: first("email"),
    phone: first("phone").replace(/^tel:/, ""),
    url: first("website"),
    location: cv.location,
    image: cv.photo,
    summary,
    profiles: [
      ...list(cv.social_networks),
      ...list(cv.custom_connections).map(({ placeholder, url }) => ({ network: placeholder, url })),
    ],
  };

  return { id: "rendercv", label: "RenderCV", resume, sections, layout, notes };
}

function renderCvKind(title: string, entries: unknown[]): Exclude<Kind, "interests"> | "section" {
  const [entry] = entries;

  if (!entries.every(isObject) || !isObject(entry)) {
    return entries.every((entry) => typeof entry === "string") &&
      /summary|about|profile|objective|welcome|introduction/i.test(title)
      ? "summary"
      : "section";
  }
  if ("company" in entry) {
    return /volunt/i.test(title) ? "volunteer" : "work";
  }
  if ("institution" in entry) {
    return "education";
  }
  if ("title" in entry) {
    return "publications";
  }
  if ("label" in entry) {
    return /language/i.test(title)
      ? "languages"
      : /skill|technolog|tool|expertise|stack/i.test(title)
        ? "skills"
        : "section";
  }
  if ("name" in entry) {
    return /award|honou?r/i.test(title)
      ? "awards"
      : /certif|licen[sc]e/i.test(title)
        ? "certificates"
        : /project|portfolio|open.?source/i.test(title)
          ? "projects"
          : "section";
  }
  return "section";
}

function renderCvEntry(kind: Kind, entry: Data): Data {
  const { start_date, end_date, date, highlights, summary, location, ...other } = entry;
  // The titles can be links
  const [, label, link] = text(entry.name ?? entry.title).match(/^\[(.+)\]\((.+)\)$/) ?? [];
  const name = plain(label ?? text(entry.name ?? entry.title));
  const common = {
    location,
    summary,
    highlights,
    // With only a start date, RenderCV prints "present" too
    ...(start_date ? { startDate: start_date, endDate: end_date } : { endDate: end_date ?? date }),
  };

  switch (kind) {
    case "work":
      return { ...other, ...common, name: plain(text(entry.company)), company: undefined };
    case "volunteer":
      return { ...other, ...common, organization: plain(text(entry.company)), company: undefined };
    case "education":
      return { ...other, ...common, studyType: entry.degree, degree: undefined };
    case "projects":
      return { ...other, ...common, name, url: link };
    case "awards":
      return { ...other, title: name, name: undefined, date: end_date ?? date, summary: words(summary, highlights) };
    case "certificates":
      return { ...other, name, url: link, date: end_date ?? date, issuer: summary, highlights, location };
    case "publications":
      return {
        ...other,
        title: undefined,
        doi: undefined,
        journal: undefined,
        name,
        authors: list(entry.authors, true).map((author) => plain(text(author))).join(", "),
        publisher: entry.journal,
        releaseDate: date,
        url: text(entry.url) || (entry.doi ? `https://doi.org/${entry.doi}` : ""),
        summary,
      };
    case "skills":
      // Split by commas, but not inside parentheses
      return { name: plain(text(entry.label)), keywords: plain(text(entry.details)).split(/,\s*(?![^()]*\))/) };
    default:
      return { language: plain(text(entry.label)), fluency: plain(text(entry.details)) };
  }
}

const RENDERCV_LISTS = ["bullet", "number", "reversed_number"];

function isList(entries: unknown[]): boolean {
  return entries.every((entry) => isObject(entry) && ("label" in entry || RENDERCV_LISTS.some((key) => key in entry)));
}

/** Entries of the sections without a block, as Markdown */
function renderCvText(entry: unknown): string {
  if (!isObject(entry)) {
    return text(entry);
  }
  const item = RENDERCV_LISTS.map((key) => entry[key]).find(Boolean);
  if (item) {
    return `- ${text(item)}`;
  }
  if (entry.label) {
    return `- **${text(entry.label)}:** ${text(entry.details)}`;
  }
  const dates = [entry.start_date, entry.start_date ? (entry.end_date ?? "present") : (entry.end_date ?? entry.date)];
  const details = [text(entry.location), dates.filter(Boolean).map(dateText).join(" – ")].filter(Boolean).join(", ");
  return [
    `**${text(entry.name)}**${details ? ` (${details})` : ""}`,
    text(entry.summary),
    list(entry.highlights, true).map((item) => `- ${text(item)}`).join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function dateText(value: unknown): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : text(value);
}

const REACTIVE_KINDS: Record<string, Kind> = {
  summary: "summary",
  experience: "work",
  education: "education",
  projects: "projects",
  skills: "skills",
  certifications: "certificates",
  awards: "awards",
  publications: "publications",
  volunteer: "volunteer",
  languages: "languages",
  interests: "interests",
};

/** https://rxresu.me: the JSON export, both the current one and the older version 4 */
function reactiveResume({ basics, picture, summary, sections, customSections, metadata }: Data): Source {
  const notes: string[] = [];
  const resume: JsonResume = {};
  const texts: NonNullable<Source["sections"]> = [];
  const layout = new Map<string, NonNullable<Source["layout"]>[number]>();
  const { summary: summaryV4, custom, ...regular } = sections as Data;
  const about = summary ?? summaryV4 ?? {};
  const isHidden = (item: Data) => item.hidden === true || item.visible === false;

  const custom5 = list(customSections).map((section) => [section.id, section] as const);
  const all = [...Object.entries(regular as Data), ...Object.entries((custom ?? {}) as Data), ...custom5];

  if (about.content) {
    layout.set("summary", { kind: "summary", title: about.title || about.name, hidden: isHidden(about) });
  }

  for (const [id, section] of all) {
    const items = list(section?.items);
    const kind = REACTIVE_KINDS[section?.type ?? id];
    const title = text(section?.title ?? section?.name) || undefined;

    if (!items.length || id === "profiles" || id === "references") {
      continue;
    }
    if (section.type === "cover-letter") {
      notes.push(`The cover letter "${title ?? ""}" wasn't imported.`);
    } else if (kind && kind !== "summary") {
      (resume[kind] ??= []).push(
        ...items.flatMap((item) => reactiveItem(kind, item).map((data) => ({ ...data, hidden: isHidden(item) }))),
      );
      layout.set(id, { kind, title, hidden: isHidden(section) });
    } else {
      const name = title ?? "Other";
      const visible = items.filter((item) => !isHidden(item));
      if (visible.length < items.length) {
        notes.push(`The hidden entries of "${name}" weren't imported.`);
      }
      texts.push({ title: name, text: visible.map(reactiveText).join("\n\n") });
      layout.set(id, { kind: "section", title: name, hidden: isHidden(section) });
    }
  }

  // [{ main, sidebar }], or [[main, sidebar]] in the version 4
  const pages: Data[] = metadata?.layout?.pages ?? metadata?.layout ?? [];
  const order = (Array.isArray(pages) ? pages : [])
    .flatMap((page) => (Array.isArray(page) ? page : [page.main, page.sidebar]))
    .flat()
    .map((id) => String(id).replace(/^custom\./, ""));
  const position = (id: string) => (order.includes(id) ? order.indexOf(id) : Infinity);

  const links = list(basics.customFields).flatMap((field) => {
    const url = [field.link, field.text, field.value].map(text).find(isUrl);
    if (!url) {
      notes.push(`The custom field "${text(field.name) || text(field.text)}" wasn't imported.`);
    }
    return url ? [{ network: text(field.text ?? field.name), url }] : [];
  });

  resume.references = list(regular.references?.items);
  resume.basics = {
    name: basics.name,
    label: basics.headline,
    email: basics.email,
    phone: basics.phone,
    location: basics.location,
    url: reactiveUrl(basics),
    image: picture?.url || basics.picture?.url,
    summary: htmlToMarkdown(text(about.content)),
    profiles: [
      ...list(regular.profiles?.items)
        .filter((item) => !isHidden(item))
        .map((item) => ({ network: item.network, username: item.username, url: reactiveUrl(item) })),
      ...links,
    ],
  };

  return {
    id: "reactive_resume",
    label: "Reactive Resume",
    resume,
    sections: texts,
    layout: [...layout].sort(([a], [b]) => position(a) - position(b) || 0).map(([, item]) => item),
    notes,
  };
}

function reactiveUrl(item: Data): string {
  return text(item.website?.url ?? item.url?.href ?? item.url?.url);
}

function reactiveItem(kind: Kind, item: Data): Data[] {
  const { dates } = item;
  // `raw` is used for texts that aren't dates
  const period = dates && !dates.raw
    ? { start: text(dates.start), end: text(dates.end) }
    : toPeriod(item.period ?? item.date);
  const description = htmlToMarkdown(text(item.description) || text(item.summary));
  const url = reactiveUrl(item);
  const range = { startDate: period.start, endDate: period.end };
  const single = period.end || period.start;

  switch (kind) {
    case "work": {
      const common = { name: item.company, location: item.location, url };
      const roles = list(item.roles);
      return roles.length
        ? roles.map((role, index) => {
            const [data] = reactiveItem("work", { ...role, roles: undefined });
            const summary = [index ? "" : description, data.summary].filter(Boolean).join("\n\n");
            return { ...data, ...common, summary };
          })
        : [{ ...common, ...range, position: item.position, summary: description }];
    }
    case "volunteer":
      return [{ organization: item.organization, position: item.position, location: item.location, url, ...range, summary: description }];
    case "education":
      return [{
        institution: item.school ?? item.institution,
        studyType: item.degree ?? item.studyType,
        area: item.area,
        score: item.grade ?? item.score,
        location: item.location,
        url,
        ...range,
        summary: description,
      }];
    case "projects": {
      // In the version 4, `description` is a subtitle
      const subtitle = item.summary ? text(item.description) : "";
      const body = htmlToMarkdown(text(item.summary) || text(item.description));
      return [{ name: item.name, url, ...range, description: subtitle, summary: body, keywords: item.keywords }];
    }
    case "awards":
      return [{ title: item.title, awarder: item.awarder, date: single, url, summary: description }];
    case "certificates":
      return [{ name: item.title ?? item.name, issuer: item.issuer, date: single, url, summary: description }];
    case "publications":
      return [{ name: item.title ?? item.name, publisher: item.publisher, releaseDate: single, url, summary: description }];
    case "languages":
      return [{ language: item.language ?? item.name, fluency: item.fluency ?? item.description }];
    default:
      return [{ name: item.name, keywords: item.keywords }];
  }
}

function reactiveText(item: Data): string {
  const name = text(item.title ?? item.name ?? item.company ?? item.recipient);
  const details = [text(item.position), text(item.location), text(item.period ?? item.date)].filter(Boolean);
  // In the version 4, `description` is a subtitle if there's also a summary
  const body = [item.content, item.description, item.summary].map((html) => htmlToMarkdown(text(html)));
  return [
    [name && `**${name}**`, details.length && `(${details.join(", ")})`].filter(Boolean).join(" "),
    ...body,
    list(item.keywords, true).join(", "),
    reactiveUrl(item),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The real files are much smaller. It protects from broken or malicious ones */
const MAX_CSV_SIZE = 5_000_000;

/** https://www.linkedin.com/mypreferences/d/download-my-data */
function linkedIn(content: Uint8Array): Source {
  const notes: string[] = [];
  const seen = new Set<string>();
  const fileName = (path: string) => path.split("/").pop()!.toLowerCase();
  let files: Record<string, Uint8Array>;

  try {
    files = unzipSync(content, {
      filter({ name, originalSize }) {
        const file = fileName(name);
        const valid = LINKEDIN_FILES.has(file) && originalSize <= MAX_CSV_SIZE && !seen.has(file);
        seen.add(file);
        return valid;
      },
    });
  } catch (error) {
    throw new Error(`The ZIP file can't be read: ${(error as Error).message}`);
  }

  /** The rows of a file, as functions that return the first column with content */
  const read = (file: string) => {
    const path = Object.keys(files).find((path) => fileName(path) === file);
    if (!path) {
      return [];
    }
    const csv = new TextDecoder().decode(files[path]);
    let rows: string[][];
    try {
      rows = parseCsv(csv, { fieldsPerRecord: -1 }) as string[][];
    } catch (error) {
      notes.push(`${file} can't be read: ${(error as Error).message}`);
      return [];
    }
    const header = (rows.shift() ?? []).map((name) => name.trim().toLowerCase());
    return rows.map(
      (row) =>
        (...names: string[]) =>
          names.map((name) => row[header.indexOf(name.toLowerCase())]?.trim()).find(Boolean) ?? "",
    );
  };

  const [profile] = read("profile.csv");
  const emails = read("email addresses.csv");
  const [phone] = read("phonenumbers.csv");
  const positions = read("positions.csv");
  const schools = read("education.csv");

  if (!profile && !positions.length && !schools.length) {
    throw new Error(
      "This ZIP file isn't a LinkedIn data export: it has no Profile.csv, Positions.csv or Education.csv.",
    );
  }

  const skills = read("skills.csv").map((get) => get("Name")).filter(Boolean);
  const range = (get: (...names: string[]) => string) => ({
    startDate: get("Started On", "Start Date"),
    endDate: get("Finished On", "End Date"),
  });

  return {
    id: "linkedin",
    label: "LinkedIn",
    notes,
    resume: {
      basics: {
        name: [profile?.("First Name"), profile?.("Last Name")].filter(Boolean).join(" "),
        label: profile?.("Headline"),
        summary: profile?.("Summary"),
        location: profile?.("Geo Location"),
        email: (emails.find((get) => /^yes$/i.test(get("Primary"))) ?? emails[0])?.("Email Address"),
        phone: phone?.("Number"),
        // [PORTFOLIO:https://example.com,OTHER:https://example.org]
        profiles: [...(profile?.("Websites") ?? "").matchAll(/(\w+):(https?:\/\/[^\s,\]]+)/g)].map(
          ([, network, url]) => ({ network: labelize(network.toLowerCase()), url }),
        ),
      },
      work: positions.map((get) => ({
        name: get("Company Name"),
        position: get("Title"),
        location: get("Location"),
        summary: get("Description"),
        ...range(get),
      })),
      education: schools.map((get) => ({
        institution: get("School Name"),
        studyType: get("Degree Name"),
        summary: [get("Notes"), get("Activities")].filter(Boolean).join("\n"),
        ...range(get),
      })),
      projects: read("projects.csv").map((get) => ({
        name: get("Title"),
        description: get("Description"),
        url: get("Url"),
        ...range(get),
      })),
      certificates: read("certifications.csv").map((get) => ({
        name: get("Name"),
        issuer: get("Authority"),
        url: get("Url"),
        date: get("Started On"),
      })),
      volunteer: read("volunteering.csv").map((get) => ({
        organization: get("Company Name", "Organization"),
        position: get("Role"),
        summary: get("Description"),
        ...range(get),
      })),
      awards: read("honors.csv").map((get) => ({
        title: get("Title"),
        awarder: get("Issuer"),
        date: get("Issued On", "Date"),
        summary: get("Description"),
      })),
      publications: read("publications.csv").map((get) => ({
        name: get("Name", "Title"),
        publisher: get("Publisher"),
        releaseDate: get("Published On", "Publication Date", "Date"),
        url: get("Url"),
        summary: get("Description"),
      })),
      languages: read("languages.csv").map((get) => ({
        language: get("Name"),
        fluency: get("Proficiency"),
      })),
      // LinkedIn has no groups of skills
      skills: skills.map((name) => ({ name })),
    },
  };
}

const LINKEDIN_FILES = new Set([
  "profile.csv",
  "email addresses.csv",
  "phonenumbers.csv",
  "positions.csv",
  "education.csv",
  "projects.csv",
  "certifications.csv",
  "volunteering.csv",
  "honors.csv",
  "publications.csv",
  "languages.csv",
  "skills.csv",
]);

function words(...values: unknown[]): string {
  return values.flat().map(text).filter(Boolean).join(" ");
}

function isObject(value: unknown): value is Data {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

/** Ignore anything that isn't a list. By default, also the items that aren't objects */
export function list(value: unknown): Data[];
export function list(value: unknown, any: true): unknown[];
export function list(value: unknown, any = false): unknown[] {
  return Array.isArray(value) ? value.filter((item) => (any ? !!item : isObject(item))) : [];
}
