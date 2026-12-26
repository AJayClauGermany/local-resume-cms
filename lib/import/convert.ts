/** From JSON Resume to the blocks and the library of this project */
import type { Data } from "../resolve.ts";
import { tidy } from "../yaml.ts";
import { KINDS, list, type Kind, type Source } from "./formats.ts";
import { isDate, isUrl, plain, safeMarkdown, splitBullets, text, toDate } from "./text.ts";

export interface Entry {
  library: string;
  data: Data;
  /** Hidden in the original resume: it's stored, but not shown */
  hidden: boolean;
}

export interface Converted {
  source: Pick<Source, "id" | "label">;
  profile: { name: string; headline: string; location: string; links: Data[] };
  /** Stored out of Git */
  contact: { email: string; phone: string };
  entries: Entry[];
  /** For the resume. The library of each block is filled later */
  blocks: (Data & { library?: string })[];
  notes: string[];
}

const BLOCKS: Record<Kind, { type: string; library?: string; title: string }> = {
  summary: { type: "summary", title: "" },
  work: { type: "experience", library: "experience", title: "Experience" },
  projects: { type: "projects", library: "projects", title: "Projects" },
  skills: { type: "skills", library: "skills", title: "Skills" },
  education: { type: "education", library: "education", title: "Education" },
  certificates: { type: "certifications", library: "certifications", title: "Certifications" },
  publications: { type: "publications", library: "publications", title: "Publications" },
  awards: { type: "awards", library: "awards", title: "Awards" },
  volunteer: { type: "volunteering", library: "volunteering", title: "Volunteering" },
  languages: { type: "languages", title: "Languages" },
  interests: { type: "text", title: "Interests" },
};

/** Same networks as RenderCV, which stores only the username */
const NETWORKS: Record<string, string> = {
  linkedin: "https://linkedin.com/in/",
  github: "https://github.com/",
  gitlab: "https://gitlab.com/",
  instagram: "https://instagram.com/",
  orcid: "https://orcid.org/",
  stackoverflow: "https://stackoverflow.com/users/",
  researchgate: "https://researchgate.net/profile/",
  youtube: "https://youtube.com/@",
  "google scholar": "https://scholar.google.com/citations?user=",
  x: "https://x.com/",
  twitter: "https://x.com/",
  bluesky: "https://bsky.app/profile/",
  reddit: "https://reddit.com/user/",
};

export function convert(source: Source): Converted {
  const { resume } = source;
  const notes = new Set(source.notes);

  /** Remember the values that have no place here, to tell the user */
  const unused = (section: string, item: Data, known: string[]) => {
    const names = Object.entries(item)
      .filter(([key, value]) => !known.includes(key) && !isBlank(value))
      .map(([key]) => key);
    if (names.length) {
      notes.add(`Not imported from ${section}: ${names.join(", ")}.`);
    }
  };

  const date = (value: unknown) => {
    const result = toDate(value);
    if (result && !isDate(result)) {
      notes.add(`The date "${result}" was kept as it is. Change it to YYYY-MM to sort it properly.`);
    }
    return result;
  };

  const url = (value: unknown) => {
    const result = text(value);
    const full = /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(result) ? `https://${result}` : result;
    if (full && !isUrl(full)) {
      notes.add(`"${full}" isn't a valid URL and wasn't imported.`);
      return "";
    }
    return full;
  };

  /** Texts can have lists, that are stored as highlights */
  const body = (highlights: unknown, ...texts: unknown[]) => {
    const parts = texts.map((value) => splitBullets(text(value)));
    const items = [...parts.flatMap(({ bullets }) => bullets), ...list(highlights, true).map(text)];
    return {
      summary: plain(parts.flatMap(({ paragraphs }) => paragraphs).join(" ")),
      highlights: items.filter(Boolean).map((item) => ({ text: safeMarkdown(item) })),
    };
  };

  const converters: Record<string, (item: Data) => Data> = {
    work(item) {
      unused("work", item, ["name", "position", "url", "location", "startDate", "endDate", "description", "summary", "highlights"]);
      return {
        role: text(item.position),
        organization: text(item.name),
        url: url(item.url),
        location: place(item.location),
        start: date(item.startDate),
        end: date(item.endDate),
        ...body(item.highlights, item.description, item.summary),
      };
    },
    volunteer(item) {
      unused("volunteer", item, ["organization", "position", "url", "location", "startDate", "endDate", "summary", "highlights"]);
      return {
        role: text(item.position),
        organization: text(item.organization),
        url: url(item.url),
        location: place(item.location),
        start: date(item.startDate),
        end: date(item.endDate),
        ...body(item.highlights, item.summary),
      };
    },
    education(item) {
      unused("education", item, ["institution", "area", "studyType", "location", "startDate", "endDate", "score", "courses", "summary", "highlights"]);
      const { summary, highlights } = body(item.highlights, item.summary);
      const courses = list(item.courses, true).map(text);
      return {
        degree: [text(item.studyType), text(item.area)].filter(Boolean).join(", "),
        institution: text(item.institution),
        location: place(item.location),
        start: date(item.startDate),
        end: date(item.endDate),
        details: [
          text(item.score) && `Score: ${text(item.score)}`,
          summary,
          ...highlights.map((item) => plain(item.text)),
          courses.length && `Courses: ${courses.join(", ")}`,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    },
    projects(item) {
      unused("projects", item, ["name", "description", "summary", "highlights", "keywords", "startDate", "endDate", "url"]);
      const { summary, highlights } = body(item.highlights, item.description, item.summary);
      const start = date(item.startDate);
      const end = date(item.endDate);
      return {
        name: text(item.name),
        url: url(item.url),
        ...(start ? { start, end } : { date: end }),
        description: summary,
        stack: list(item.keywords, true).map(text),
        highlights,
      };
    },
    skills(item) {
      unused("skills", item, ["name", "keywords"]);
      return { name: text(item.name), skills: list(item.keywords, true).map(text).filter(Boolean) };
    },
    certificates(item) {
      unused("certificates", item, ["name", "date", "url", "issuer"]);
      return { name: text(item.name), issuer: plain(text(item.issuer)), date: date(item.date), url: url(item.url) };
    },
    publications(item) {
      unused("publications", item, ["name", "authors", "publisher", "releaseDate", "url", "summary"]);
      return {
        name: text(item.name),
        authors: text(item.authors),
        publisher: text(item.publisher),
        date: date(item.releaseDate),
        url: url(item.url),
        summary: flat(item.summary),
      };
    },
    awards(item) {
      unused("awards", item, ["title", "date", "awarder", "summary"]);
      return {
        name: text(item.title),
        issuer: text(item.awarder),
        date: date(item.date),
        summary: flat(item.summary),
      };
    },
  };

  const entries: Entry[] = [];

  for (const [kind, converter] of Object.entries(converters)) {
    const { library } = BLOCKS[kind as Kind];

    for (const [index, { hidden = false, ...item }] of groupSkills(kind, list(resume[kind as "work"])).entries()) {
      const data = tidy(converter(item));

      if (kind === "skills") {
        data.order = index + 1; // They have no dates to sort them
      }

      if (data.name || data.role || data.organization || data.degree || data.institution) {
        entries.push({ library: library!, data, hidden });
      } else if (Object.values(item).some((value) => !isBlank(value))) {
        notes.add(`An entry of ${kind} without a name was skipped.`);
      }
    }
  }

  const { basics = {} } = resume;
  unused("basics", basics, ["name", "label", "email", "phone", "url", "summary", "location", "profiles"]);

  if (basics.location && ["address", "postalCode"].some((key) => text(basics.location[key]))) {
    notes.add("Your address wasn't imported, only the city: resumes rarely need it.");
  }
  if (list(resume.references).length) {
    notes.add("The references weren't imported, because they are personal data of other people.");
  }

  const links = [
    { url: text(basics.url) },
    ...list(basics.profiles).map(({ network, username, url }) => ({
      label: text(network),
      url: text(url) || (username && NETWORKS[text(network).toLowerCase()] + text(username)) || "",
    })),
  ]
    .filter((link) => link.url && !link.url.startsWith("undefined"))
    .map((link) => ({ ...link, url: url(link.url) }))
    .filter((link) => link.url);

  return {
    source,
    profile: {
      name: text(basics.name),
      headline: text(basics.label),
      location: place(basics.location),
      links: links.filter((link, index) => links.findIndex(({ url }) => url === link.url) === index),
    },
    contact: { email: text(basics.email), phone: text(basics.phone) },
    entries,
    blocks: createBlocks(source, entries, notes),
    notes: [...notes],
  };
}

function createBlocks({ resume, sections = [], layout = [] }: Source, entries: Entry[], notes: Set<string>) {
  const summary = safeMarkdown(text(resume.basics?.summary));
  const languages = list(resume.languages)
    .map((item) => tidy({ name: text(item.language), level: text(item.fluency) }))
    .filter((item) => item.name);
  const interests = list(resume.interests)
    .map(({ name, keywords }) => {
      const details = list(keywords, true).map(text).join(", ");
      return `- ${text(name)}${details ? `: ${details}` : ""}`;
    })
    .join("\n");

  const content = (kind: Kind): Data | undefined => {
    switch (kind) {
      case "summary":
        return summary ? { text: summary } : undefined;
      case "languages":
        return languages.length ? { languages } : undefined;
      case "interests":
        return interests ? { text: safeMarkdown(interests) } : undefined;
    }
    const { library } = BLOCKS[kind];
    return entries.some((entry) => entry.library === library) ? { library } : undefined;
  };

  const blocks: Data[] = [{ type: "headline" }];
  const pending = new Set<Kind>(KINDS);

  const add = (kind: Kind, title = BLOCKS[kind].title, hidden = false) => {
    const data = pending.delete(kind) && content(kind);
    if (data) {
      blocks.push({ type: BLOCKS[kind].type, title, ...data, hidden: hidden || undefined });
    }
  };

  for (const { kind, title, hidden } of layout) {
    if (kind === "section") {
      const section = sections.find((section) => section.title === title);
      if (section?.text) {
        blocks.push({ type: "text", title, text: safeMarkdown(section.text), hidden: hidden || undefined });
      }
    } else {
      if (!pending.has(kind)) {
        notes.add(`The section "${title}" was joined with the other one of the same type.`);
      }
      add(kind, title, hidden);
    }
  }

  // The formats without layout, or the sections missing in it
  [...pending].forEach((kind) => add(kind));
  return blocks.map((block) => tidy(block) as Data & { type: string });
}

/** Skills without keywords are a flat list, so store them in a single group */
function groupSkills(kind: string, items: Data[]): Data[] {
  if (kind !== "skills") {
    return items;
  }
  const isFlat = (item: Data) => !list(item.keywords, true).length;
  const flat = items.filter((item) => isFlat(item) && !item.hidden);

  return flat.length > 1
    ? [{ name: "Skills", keywords: flat.map((item) => item.name) }, ...items.filter((item) => !flat.includes(item))]
    : items;
}

/** The city, region and country, but not the address */
function place(location: unknown): string {
  if (!location || typeof location !== "object") {
    return text(location);
  }
  const { city, region, country, countryCode } = location as Data;
  return [text(city), text(region) || text(country) || text(countryCode)].filter(Boolean).join(", ");
}

/** For the fields without lists or formatting */
function flat(value: unknown): string {
  const { paragraphs, bullets } = splitBullets(text(value));
  return plain([paragraphs.join(" "), ...bullets].filter(Boolean).join(" · "));
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "" || value === false || (Array.isArray(value) && !value.length);
}
