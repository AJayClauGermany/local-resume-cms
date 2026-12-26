/**
 * Where the content is stored. Resumes, applications and copies of sent resumes
 * can be in two places: `src/<folder>/`, for the content that can be public, and
 * `src/private/<folder>/`, that Git ignores. The names are unique among both, so
 * moving a file doesn't break the references to it.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type Site from "@lumeland/core/site.ts";
import { uniqueName } from "./names.ts";
import type { Data } from "./resolve.ts";

export const PRIVATE_DIR = "private";

export const FOLDERS = ["resumes", "applications", "sent"] as const;
export type Folder = (typeof FOLDERS)[number];

/** Both places, relative to src. If a file is in both, the private one wins */
export function places(folder: string): string[] {
  return [`${PRIVATE_DIR}/${folder}`, folder];
}

/** Path of a file, relative to src */
export function findContent(src: string, folder: Folder, name: string): string | undefined {
  return places(folder)
    .map((dir) => `${dir}/${name}.yml`)
    .find((path) => existsSync(join(src, path)));
}

/** A name that isn't used in any of the places */
export function freeName(src: string, folder: Folder, text: string): string {
  return uniqueName((name) => !!findContent(src, folder, name), text);
}

/** Move a file to the private folder, if it isn't there yet */
export function makePrivate(src: string, folder: Folder, name: string) {
  const [target] = places(folder);

  if (findContent(src, folder, name) === `${folder}/${name}.yml`) {
    mkdirSync(join(src, target), { recursive: true });
    renameSync(join(src, folder, `${name}.yml`), join(src, target, `${name}.yml`));
  }
}

/** Lume plugin to load the content of both places */
export function content() {
  return (site: Site) => {
    migrate(site.src());

    // Load only these folders: the others have private values, or the files of a repository
    const inside = `/${PRIVATE_DIR}/`;
    site.ignore(
      (path) =>
        path.startsWith(inside) && !FOLDERS.includes(path.slice(inside.length).split("/")[0] as Folder),
    );
    // Otherwise, it would be rebuilt after every commit
    site.options.watcher.ignore.push((path: string) => path.startsWith(`${inside}.git/`));

    site.data("isPrivate", true, `/${PRIVATE_DIR}`);

    for (const folder of FOLDERS) {
      // The same URL in both places
      site.data("url", (page: Data) => `/${folder}/${page.data.basename}/`, inside + folder);
    }

    site.preprocess((pages) => {
      for (const { sourcePath, data } of pages) {
        const folder = FOLDERS.find((folder) => sourcePath.startsWith(`/${folder}/`));

        if (folder && existsSync(site.src(PRIVATE_DIR, folder, `${data.basename}.yml`))) {
          console.warn(`[private] "${data.basename}" is in src/${folder}/ and in src${inside}${folder}/. Rename or delete one of them`);
        }
        if (folder && data.private) {
          console.warn(`[private] src${sourcePath} isn't private: move it to src${inside}${folder}/`);
        }
      }
    });
  };
}

/** In the first version, the private values were in src/_private/ */
export function migrate(src: string) {
  const old = join(src, "_private");

  if (!existsSync(old)) {
    return;
  }

  const move = (from: string, to: string) => {
    const [source, target] = [join(old, from), join(src, PRIVATE_DIR, to)];

    if (existsSync(source)) {
      if (existsSync(target)) {
        console.warn(`[private] src/_private/${from} is no longer used, but src/${PRIVATE_DIR}/${to} already exists. Please merge them`);
        return;
      }
      mkdirSync(dirname(target), { recursive: true });
      renameSync(source, target);
      console.log(`[private] Moved src/_private/${from} to src/${PRIVATE_DIR}/${to}`);
    }
  };

  move("data.yml", "data.yml");
  move("sent", "sent-values");

  if (!readdirSync(old).length) {
    rmdirSync(old);
  }
}
