/** Lume plugin with the applications: status, statistics and copies of what was sent */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type Site from "@lumeland/core/site.ts";
import { isoDate, localToday, summarize, track, type Tracking } from "./applications.ts";
import { freeName, places } from "./content.ts";
import { fillPrivate, findReferences, readPrivate, snapshotFile, writePrivate } from "./private.ts";
import type { Data } from "./resolve.ts";
import { toYaml } from "./yaml.ts";

export interface Options {
  /** Suggest a follow up after these days without activity */
  followUpDays?: number;
}

export function tracker({ followUpDays = 10 }: Options = {}) {
  return (site: Site) => {
    for (const dir of places("applications")) {
      site.data("type", "application", `/${dir}`);
      site.data("layout", "application.pug", `/${dir}`);
      site.data("renderOrder", 1, `/${dir}`);
    }

    site.preprocess((pages) => {
      const privateValues = readPrivate(site.src());

      for (const page of pages) {
        const data = page.data as Data;

        if (data.type === "application") {
          for (const key of PRIVATE_KEYS) {
            data[key] = fillPrivate(data[key], privateValues);
          }
          data.title = [data.company, data.role].filter(Boolean).join(" — ");
          data.tracking = track(data, { followUpDays });
        } else if (data.type === "dashboard") {
          // Rendered later (see renderOrder), so all other pages are ready
          Object.assign(data, overview(site));
        }
      }
    });
  };
}

/** Fields of an application that can use private values */
const PRIVATE_KEYS = [
  "company", "role", "location", "salary", "posting", "found_at", "notes", "contacts", "timeline",
];

const STAGES = ["offer", "active", "waiting", "draft", "closed"];

function overview(site: Site) {
  const applications = byType(site, "application").sort(
    (a, b) =>
      STAGES.indexOf(a.tracking.stage) - STAGES.indexOf(b.tracking.stage) ||
      (b.tracking.lastActivity ?? "").localeCompare(a.tracking.lastActivity ?? ""),
  );
  const tracking = (items: Data[]): Tracking[] => items.map((item) => item.tracking);

  return {
    applications,
    summary: summarize(tracking(applications)),
    resumes: byType(site, "resume")
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((resume) => ({
        ...resume,
        summary: summarize(
          tracking(applications.filter(({ resume: id }) => id === resume.basename)),
        ),
      })),
  };
}

function byType(site: Site, type: string): Data[] {
  return site.pages.map((page) => page.data as Data).filter((data) => data.type === type);
}

/**
 * Store the resume as it is right now in the folder "sent", with all its data resolved.
 * It's private if the application or the resume are. Changing the library or the resume later won't affect this copy. It keeps the
 * references to the private values, whose current content is stored out of Git.
 * Returns the name of the copy.
 */
export function freezeResume(site: Site, application: Data): string | undefined {
  const resume = byType(site, "resume").find(({ basename }) => basename === application.resume);

  if (!resume) {
    console.warn(`[applications] Resume "${application.resume}" not found, no copy was stored`);
    return;
  }

  const applied = application.timeline?.find((item: Data) => item.event === "applied");
  const sentOn = isoDate(applied?.date) ?? localToday();
  // Never overwrites: these files are the record of what other people received
  const name = freeName(site.src(), "sent", `${sentOn}-${application.company}-${application.role}`);

  const { title, theme, paper, accent, text_size, lang, resolvedProfile: profile, resolved } = resume;
  const values = readPrivate(site.src());
  const used = [...findReferences([profile, resolved])].filter((name) => Object.hasOwn(values, name));

  if (used.length) {
    writePrivate(
      site.src(),
      Object.fromEntries(used.map((name) => [name, values[name]])),
      snapshotFile(name),
    );
  }

  const [privateDir, publicDir] = places("sent");
  const file = site.src(application.private || resume.isPrivate ? privateDir : publicDir, `${name}.yml`);

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    toYaml({
      title,
      company: application.company,
      resume: application.resume,
      sent_on: sentOn,
      theme,
      paper,
      accent,
      text_size,
      lang,
      profile,
      blocks: resolved,
    }),
  );

  return name;
}
