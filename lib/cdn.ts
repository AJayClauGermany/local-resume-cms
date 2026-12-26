/**
 * LumeCMS loads its icons and a couple of scripts from cdn.jsdelivr.net.
 * This module finds those files on disk instead, so the CMS works offline.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const CDN = "https://cdn.jsdelivr.net/";

const modules = fileURLToPath(new URL("../node_modules", import.meta.url));
const cache = join(modules, ".cache", "local-resume-cms");

/** Get a file like "npm/@phosphor-icons/core@2.1.1/assets/regular/star.svg" */
export async function readCdnFile(path: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!isAllowed(path)) {
    return;
  }

  const [, name, version, file] = path.match(/^npm\/((?:@[^/@]+\/)?[^/@]+)@([^/]+)\/(.+)$/) ?? [];

  if (name && installedVersion(name) === version) {
    const root = join(modules, name);
    const local = inside(root, file);
    return local && existsSync(local) ? new Uint8Array(await readFile(local)) : undefined;
  }

  const cached = inside(cache, path);
  if (!cached) {
    return;
  }
  if (existsSync(cached)) {
    return new Uint8Array(await readFile(cached));
  }

  const response = await fetch(new URL(path, CDN));
  if (!response.ok) {
    return;
  }

  const content = new Uint8Array(await response.arrayBuffer());
  await mkdir(dirname(cached), { recursive: true });
  await writeFile(cached, content);
  return content;
}

/**
 * These files run in the same origin as the CMS, so serve only what it uses.
 * Otherwise a link to any package of the CDN could execute its code here.
 */
function isAllowed(path: string): boolean {
  return (
    /^npm\/@phosphor-icons\/core@[\d.]+\/assets\/\w+\/[\w-]+\.svg$/.test(path) ||
    findCdnFiles().includes(path)
  );
}

/** The complete URLs that appear in the code of the CMS */
export function findCdnFiles(): string[] {
  const build = join(modules, "@lumeland/cms/build");
  const files = new Set<string>();

  for (const dir of ["core/templates", "static/components"]) {
    for (const name of readdirSync(join(build, dir), { recursive: true }) as string[]) {
      if (/\.(vto|js)$/.test(name)) {
        const code = readFileSync(join(build, dir, name), "utf8");
        for (const [, path] of code.matchAll(/https:\/\/cdn\.jsdelivr\.net\/([\w@./-]+\.[a-z]+)\b/g)) {
          files.add(path);
        }
      }
    }
  }

  return [...files];
}

function installedVersion(name: string): string | undefined {
  const file = inside(modules, join(name, "package.json"));
  return file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).version : undefined;
}

/** Resolve a path, making sure it doesn't escape from the folder */
function inside(root: string, path: string): string | undefined {
  const full = resolve(root, path);
  return full.startsWith(root + sep) ? full : undefined;
}
