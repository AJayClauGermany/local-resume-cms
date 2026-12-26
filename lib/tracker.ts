/** Lume plugin with the applications: status, statistics and copies of what was sent */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type Site from "@lumeland/core/site.ts";
import { isoDate, localToday, summarize, track, type Tracking } from "./applications.ts";
import type { Data } from "./resolve.ts";
import { uniqueName } from "./names.ts";
import { toYaml } from "./yaml.ts";

export interface Options {
  /** Suggest a follow up after these days without activity */
  followUpDays?: number;
}

export function tracker({ followUpDays = 10 }: Options = {}) {
  return (site: Site) => {
    site.data("type", "application", "/applications");
    site.data("layout", "application.pug", "/applications");
    site.data("renderOrder", 1, "/applications");

    site.preprocess((pages) => {
      for (const page of pages) {
        const data = page.data as Data;

        if (data.type === "application") {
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
 * Store the resume as it is right now in src/sent/, with all its data resolved.
 * Changing the library or the resume later won't affect this copy.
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
  const dir = site.src("sent");
  // Never overwrites: these files are the record of what other people received
  const name = uniqueName(dir, `${sentOn}-${application.company}-${application.role}`);

  const { title, theme, paper, accent, text_size, lang, profile, resolved } = resume;

  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name}.yml`),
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
