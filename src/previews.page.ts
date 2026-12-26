/** For each resume: the same content with the other themes, and all of them side by side */
import type { Data } from "../lib/resolve.ts";

export const renderOrder = 1;

export default function* ({ search, themes }: Lume.Data & { themes: () => string[] }) {
  for (const resume of search.pages("type=resume") as Data[]) {
    const names = themes();

    for (const theme of names.filter((name) => name !== resume.theme)) {
      yield {
        ...pick(resume, ["title", "paper", "accent", "text_size", "original"]),
        type: "preview",
        frozen: true, // It's already resolved
        profile: resume.resolvedProfile,
        blocks: resume.resolved,
        originalTheme: resume.theme,
        theme,
        url: `${resume.url}themes/${theme}/`,
      };
    }

    yield {
      title: `Compare ${resume.title}`,
      type: "compare",
      layout: "compare.pug",
      url: `${resume.url}compare/`,
      resume: { title: resume.title, url: resume.url },
      versions: names.map((name) => ({
        name,
        url: name === resume.theme ? resume.url : `${resume.url}themes/${name}/`,
      })),
    };
  }
}

function pick(data: Data, keys: string[]): Data {
  return Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]]));
}
