/** The configuration of LumeCMS, generated from the blocks */
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import createCMS from "@lumeland/cms";
import { parse } from "deno-std/yaml/parse.js";
import type { PreviewUrl } from "@lumeland/cms/types.ts";
import type Site from "@lumeland/core/site.ts";
import { EVENTS, localToday, track } from "./applications.ts";
import { labelize, type BlockRegistry, type Field, type Library } from "./blocks.ts";
import { findContent, freeName, makePrivate, type Folder } from "./content.ts";
import { escape } from "./format.ts";
import { commitContent } from "./git.ts";
import { fillPattern, uniqueName } from "./names.ts";
import { contentReferences, PRIVATE_FILE, privateName, readPrivate, reference } from "./private.ts";
import type { Data } from "./resolve.ts";
import { DEFAULT_ACCENT, DEFAULT_THEME, getThemes } from "./resume.ts";
import { ContentStorage, Files } from "./storage.ts";
import { freezeResume } from "./tracker.ts";
import { tidy } from "./yaml.ts";

/** Adapt the fields of a form before passing them to LumeCMS */
function toForm(fields: Field[]): Field[] {
  return withLabels(fields).map((item) => {
    const field = item as Data;

    // The form expects an array, but empty lists aren't stored in the files
    if (LISTS.has(field.type)) {
      const { init } = field;
      field.init = (field: Data, cms: unknown, data?: Data, document?: unknown) => {
        // If it's a new document leave it empty, to store the values in the order of the form
        if (data && Object.keys(data).length) {
          fillLists([field], data);
        }
        return init?.(field, cms, data, document);
      };
    }
    return field as Field;
  });
}

const LISTS = new Set(["object-list", "choose-list"]);

/** Add the missing lists to the data, at any depth */
export function fillLists(fields: Data[], data: Data) {
  for (const { name, type, fields: children } of fields) {
    if (LISTS.has(type)) {
      data[name] ??= [];
      for (const item of data[name]) {
        const own =
          type === "choose-list"
            ? children.find((child: Data) => child.name === item.type)?.fields
            : children;
        fillLists(own ?? [], item);
      }
    } else if (type === "object" && data[name]) {
      fillLists(children, data[name]);
    }
  }
}

/** LumeCMS uses the name as the label. Show "Start date" instead of "start_date" */
export function withLabels(fields: Field[]): Field[] {
  return fields.map((item) => {
    const field: Data =
      typeof item === "string"
        ? parseField(item)
        : { ...(item as Data), fields: (item as Data).fields && withLabels((item as Data).fields) };

    field.label ??= field.name === "url" ? "URL" : labelize(field.name);
    if (!field.fields) {
      delete field.fields;
    }
    return field as Field;
  });
}

/** The short syntax of LumeCMS: "name: text" or "name: text!" if it's required */
function parseField(text: string): Data {
  const [name, type] = text.split(":").map((part) => part.trim());
  return type?.endsWith("!")
    ? { name, type: type.slice(0, -1), attributes: { required: true } }
    : { name, type };
}

const TAGS_HELP =
  "Leave it empty to show it always. Otherwise, it's shown only in resumes with at least one of these tags in their focus.";

export function createResumeCms(site: Site, { blocks, libraries }: BlockRegistry) {
  // LumeCMS fails if they don't exist, and Git doesn't store empty folders
  for (const dir of [
    "resumes",
    "applications",
    ...[...libraries.keys()].map((name) => `_data/library/${name}`),
  ]) {
    mkdirSync(site.src(dir), { recursive: true });
  }

  const cms = createCMS({
    site: {
      name: "Resume CMS",
      description: "Everything is stored in this computer, as YAML files in the <code>src</code> folder.",
      body: `<p><a href="/">← Back to the dashboard</a></p>`,
    },
  });

  // By default, saving an empty number stores a 0
  const number = cms.fields.get("number")!;
  cms.field("number", {
    ...number,
    applyChanges(data, changes, field, ...args) {
      const { name } = field as unknown as { name: string };
      if (changes[name] === "" || changes[name] === undefined) {
        delete data[name];
        return;
      }
      return number.applyChanges(data, changes, field, ...args);
    },
  });

  cms.storage("src", new Files({ root: site.src() }));
  for (const folder of ["resumes", "applications"] as const) {
    cms.storage(folder, new ContentStorage(site.src(), folder));
  }

  cms.collection({
    name: "resumes",
    label: "Resumes",
    icon: "file-text",
    description: "One file per version of your resume. Duplicate one to tailor it for a job.",
    store: "resumes",
    documentName: contentName(site, "resumes", "{title}"),
    documentLabel: (name) => ({ label: fileLabel(name), flags: privateFlag(site, "resumes", name) }),
    transform: (data) => void tidy(data),
    fields: toForm(resumeFields(site, blocks, libraries)),
  });

  cms.collection({
    name: "applications",
    label: "Applications",
    icon: "paper-plane-tilt",
    description: "Where you sent your resume and what happened next.",
    store: "applications",
    documentName: contentName(site, "applications", "{company}-{role}"),
    documentLabel: (name) => ({
      label: fileLabel(name),
      flags: { ...applicationFlags(site, name), ...privateFlag(site, "applications", name) },
    }),
    transform(data) {
      tidy(data);
      const applied = data.timeline?.some((item: Data) => item.event === "applied");
      if (applied && data.resume && !data.sent) {
        data.sent = freezeResume(site, data);
      }
      if (data.private && data.sent) {
        makePrivate(site.src(), "sent", data.sent);
      }
      tidy(data);
    },
    fields: toForm(APPLICATION_FIELDS),
  });

  cms.document({
    name: "profile",
    label: "Profile",
    icon: "user",
    description: "Your name and contact details, shared by all resumes.",
    store: "src:_data/profile.yml",
    previewUrl: previewResume(site),
    transform: (data) => void tidy(data),
    fields: toForm(profileFields(site)),
  });

  cms.document({
    name: "private",
    label: "Private data",
    icon: "lock",
    description: `Your phone, emails… Stored in <code>src/${PRIVATE_FILE}</code>, which Git ignores. Write <code>$private.name</code> in any other text to use a value from here.`,
    store: `src:${PRIVATE_FILE}`,
    previewUrl: previewResume(site),
    transform: (data) => void tidy(data),
    fields: [
      {
        name: "values",
        type: "map",
        label: "Private value",
        description: "Name and value. For example, <code>email_linkedin</code> to have a different email there.",
        init(_field: Data, _cms: unknown, data?: Data) {
          if (data) {
            // Suggest the names already in use
            const names = [...contentReferences(site.src())].map((name) => [name, ""]);
            data.values = { ...Object.fromEntries(names), ...data.values };
          }
        },
        transform: (values: Record<string, string>) =>
          Object.fromEntries(
            Object.entries(values).map(([name, value]) => [privateName(name), value.trim()]),
          ),
      },
    ],
  });

  for (const library of libraries.values()) {
    cms.collection({
      name: library.name,
      label: library.label ?? labelize(library.name),
      icon: library.icon ?? "stack",
      description: library.description,
      store: `src:_data/library/${library.name}/*.yml`,
      documentName: library.filename
        ? fileName(site.src("_data/library", library.name), library.filename)
        : undefined,
      documentLabel: fileLabel,
      previewUrl: previewResume(site, library.name, blocks),
      transform: (data) => void tidy(data),
      fields: toForm(libraryFields(library)),
    });
  }

  cms.action({
    name: "commit",
    icon: "git-commit",
    description:
      "Save your content in the local Git history. The private folder is saved in its own repository, if it has one. Nothing is pushed.",
    action: () =>
      new Response(
        `<!doctype html><body style="font:14px system-ui;color-scheme:light dark"><pre style="white-space:pre-wrap">${escape(commitContent(site.root()))}</pre>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      ),
  });

  return cms;
}

function resumeFields(
  site: Site,
  blocks: BlockRegistry["blocks"],
  libraries: BlockRegistry["libraries"],
): Field[] {
  return [
    {
      name: "title",
      type: "text",
      description: "Used in the dashboard and in the name of the PDF, but not in the resume itself.",
      attributes: { required: true, placeholder: "Frontend Engineer" },
    },
    {
      name: "private",
      type: "checkbox",
      label: "Private",
      description: `Store it in <code>src/private/resumes/</code>, which Git ignores. ${HISTORY_HELP}`,
    },
    {
      name: "focus",
      type: "list",
      description:
        "Tags to tailor this resume. Tagged entries and highlights are shown only if they match one. Leave it empty to show everything.",
      init(field: Data) {
        field.options = libraryTags(site);
      },
    },
    {
      name: "blocks",
      type: "choose-list",
      label: "Blocks",
      fields: [...blocks.values()].map((block) => ({
        name: block.type,
        type: "object" as const,
        label: block.label,
        description: block.description,
        fields: [...block.fields, ...commonBlockFields(block.library, libraries)],
      })),
    },
    {
      name: "theme",
      type: "select",
      view: "design",
      value: DEFAULT_THEME,
      description: "To see them with this resume, use <em>Compare</em> in its toolbar.",
      options: [],
      init(field: Data) {
        // Not only at startup, to include the new ones
        field.options = [...getThemes(site).keys()].map((name) => ({ value: name, label: name }));
      },
    },
    {
      name: "contact",
      type: "object",
      label: "Contact details in this resume",
      description: "Leave them empty to use the ones in your profile.",
      fields: ["email", "phone", "location"].map((name) => contactField(site, name)),
    },
    { name: "paper", type: "select", view: "design", value: "A4", options: ["A4", "Letter"] },
    {
      name: "accent",
      type: "color",
      label: "Accent color",
      view: "design",
      value: DEFAULT_ACCENT,
      // Color inputs can't be empty: without a value they would store black
      init(_field: Data, _cms: unknown, data?: Data) {
        if (data && Object.keys(data).length) {
          data.accent ??= DEFAULT_ACCENT;
        }
      },
      transform: (value: string) => (value === DEFAULT_ACCENT ? undefined : value),
    },
    {
      name: "text_size",
      type: "number",
      label: "Text size (%)",
      view: "design",
      description: "To fit the content in the page. By default is 100.",
      attributes: { min: 60, max: 140, placeholder: "100" },
    },
  ];
}

function commonBlockFields(name: string | undefined, libraries: Map<string, Library>): Field[] {
  const hidden: Field = {
    name: "hidden",
    type: "checkbox",
    label: "Hide this block",
    transform: (value: boolean) => value || undefined,
  };

  if (!name) {
    return [hidden];
  }

  const label = libraries.get(name)?.label ?? labelize(name);

  return [
    {
      name: "only",
      type: "relation-list",
      label: `Only these entries`,
      description: `By default it shows everything in "${label}" that matches the focus, most recent first. Pick entries here to choose them, and their order, by hand.`,
      collection: name,
      option: ({ name }: { name: string }) => ({ value: name.replace(/\.yml$/, ""), label: fileLabel(name) }),
    },
    { name: "limit", type: "number", label: "Maximum of entries", attributes: { min: 1 } },
    hidden,
  ];
}

function libraryFields(library: Library): Field[] {
  return [
    ...(library.fields ?? []),
    { name: "tags", type: "list", description: TAGS_HELP },
    {
      name: "order",
      type: "number",
      description: "Entries with a number go first. The others are sorted by date.",
    },
  ];
}

/** A text that suggests the private values */
function contactField(site: Site, name: string): Field {
  return {
    name,
    type: "text",
    init(field: Data) {
      field.options = Object.keys(readPrivate(site.src())).map(reference);
    },
  };
}

function profileFields(site: Site): Field[] {
  return [
    "name: text!",
    { name: "headline", type: "text", description: "Each resume can use a different one." },
    {
      ...(contactField(site, "email") as Data),
      description:
        'To keep it out of Git, store it in <a href="/admin/document/private/edit">Private data</a> and write here <code>$private.email</code>.',
    } as Field,
    contactField(site, "phone"),
    contactField(site, "location"),
    {
      name: "links",
      type: "object-list",
      fields: [
        { name: "label", type: "text", description: "If it's empty, the URL is shown." },
        "url: url!",
      ],
    },
  ];
}

const HISTORY_HELP = "If it was already committed, it's still in the history of the repository.";

const APPLICATION_FIELDS: Field[] = [
  "company: text!",
  "role: text!",
  {
    name: "private",
    type: "checkbox",
    label: "Private",
    value: true,
    description: `Store it, and the copy of the resume, in <code>src/private/</code>, which Git ignores. ${HISTORY_HELP}`,
  },
  {
    name: "resume",
    type: "relation",
    collection: "resumes",
    option: ({ name }: { name: string }) => ({ value: name.replace(/\.yml$/, ""), label: fileLabel(name) }),
  },
  {
    name: "timeline",
    type: "object-list",
    label: "Timeline",
    description:
      'Add an event every time something happens: the status is calculated from here. A copy of the resume is stored when you add "I applied".',
    fields: [
      {
        name: "event",
        type: "select",
        value: "applied",
        options: Object.entries(EVENTS).map(([value, { label }]) => ({ value, label })),
      },
      { name: "date", type: "date", init: (field: Data) => void (field.value = localToday()) },
      { name: "note", type: "textarea" },
    ],
  },
  { name: "posting", type: "url", label: "Job posting" },
  "location: text",
  "salary: text",
  { name: "found_at", type: "text", description: "Referral, job board, recruiter…" },
  {
    name: "contacts",
    type: "object-list",
    fields: ["name: text", "role: text", "email: text"],
  },
  { name: "notes", type: "markdown", upload: false },
  {
    name: "sent",
    type: "text",
    label: "Stored copy",
    description:
      'The name of the copy of the resume you sent. It\'s created automatically after adding "I applied". Clear it to store a new one.',
  },
];

/** Names for new files. LumeCMS would overwrite an existing file with the same name */
function fileName(dir: string, pattern: string) {
  return (data: Data) => `${uniqueName(dir, fillPattern(pattern, data))}.yml`;
}

function contentName(site: Site, folder: Folder, pattern: string) {
  return (data: Data) => `${freeName(site.src(), folder, fillPattern(pattern, data))}.yml`;
}

function fileLabel(name: string): string {
  return labelize(name.replace(/\.yml$/, ""));
}

function privateFlag(site: Site, folder: Folder, file: string): Record<string, string> {
  const isPrivate = findContent(site.src(), folder, file.replace(/\.yml$/, ""))?.startsWith("private/");
  return isPrivate ? { "Ignored by Git": "Private" } : {};
}

function applicationFlags(site: Site, name: string): Record<string, string> {
  try {
    const file = join(site.src(), findContent(site.src(), "applications", name.replace(/\.yml$/, ""))!);
    const { status, followUp } = track(parse(readFileSync(file, "utf8")) as Data);
    return { Status: status, ...(followUp && { "Next step": "Follow up?" }) };
  } catch {
    return {}; // New or broken file
  }
}

/** All tags used in the library, to suggest them */
function libraryTags(site: Site): string[] {
  const tags = new Set<string>();
  const dir = site.src("_data/library");

  const collect = (value: unknown, key?: string) => {
    if (Array.isArray(value)) {
      value.forEach((item) => (key === "tags" ? tags.add(String(item)) : collect(item)));
    } else if (value && typeof value === "object") {
      Object.entries(value).forEach(([key, item]) => collect(item, key));
    }
  };

  const files = existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]) : [];

  for (const file of files) {
    if (file.endsWith(".yml")) {
      try {
        collect(parse(readFileSync(`${dir}/${file}`, "utf8")));
      } catch {
        // The CMS already shows the error when the file is edited
      }
    }
  }

  return [...tags].sort();
}

/** The library has no pages, so preview a resume that uses the edited data */
function previewResume(site: Site, library?: string, blocks?: BlockRegistry["blocks"]): PreviewUrl {
  const find = () =>
    site.pages.find(
      ({ data }) =>
        data.type === "resume" &&
        (!library ||
          (data.resolved as Data[]).some(({ type }) => blocks?.get(type)?.library === library)),
    )?.data.url;

  return (_file, _cms, changed) =>
    changed
      ? new Promise((resolve) =>
          site.addEventListener("idle", () => resolve(find()), { once: true }),
        )
      : find();
}
