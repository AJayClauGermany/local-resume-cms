/**
 * Lume plugin that renders the resumes.
 *
 * For every page with `type: resume` it resolves the blocks, renders each one
 * with its component and hands the result to a theme: a regular Lume layout
 * stored in src/_includes/themes/, in any template engine.
 */
import { existsSync, readdirSync } from "node:fs";
import { extname } from "node:path";
import type { Page } from "@lumeland/core/file.ts";
import type Site from "@lumeland/core/site.ts";
import { reloadProcess } from "@lumeland/core/services/hmr.ts";
import { fingerprint, loadBlocks, type BlockRegistry } from "./blocks.ts";
import { places } from "./content.ts";
import { escape } from "./format.ts";
import {
  fillPrivate,
  PRIVATE_FILE,
  readPrivate,
  snapshotFile,
  type PrivateValues,
} from "./private.ts";
import { resolveBlocks, type Data, type ResolvedBlock } from "./resolve.ts";

export const DEFAULT_THEME = "classic";
export const DEFAULT_ACCENT = "#1d4ed8";

/** Page types printed as a resume */
const RESUME_TYPES = new Set(["resume", "preview", "sent"]);

/** What themes receive in the `blocks` variable */
export interface RenderedBlock {
  type: string;
  /** The block rendered with its own template */
  html: string;
  /** The data behind it, for themes that prefer to do their own markup */
  data: ResolvedBlock;
}

export function getThemes(site: Site): Map<string, string> {
  const dir = site.src("_includes/themes");
  const files = existsSync(dir) ? readdirSync(dir) : [];

  return new Map(
    files
      .filter((file) => !/^[._]/.test(file) && extname(file))
      .sort()
      .map((file) => [file.slice(0, -extname(file).length), `themes/${file}`]),
  );
}

export function resumes(registry: BlockRegistry) {
  return (site: Site) => {
    // Set here and not in _data.yml files, to keep these folders only for content
    places("resumes").forEach((dir) => site.data("type", "resume", `/${dir}`));
    places("sent").forEach((dir) => site.data("type", "sent", `/${dir}`).data("frozen", true, `/${dir}`));

    // Used by src/previews.page.ts
    site.data("themes", () => [...getThemes(site).keys()]);

    registry.errors.forEach((error) => console.error(`[blocks] ${error}`));

    site.preprocess(async (pages) => {
      const themes = getThemes(site);
      const current = readPrivate(site.src());
      const missing = new Set<string>();

      for (const page of pages) {
        const { type, basename } = page.data;

        if (RESUME_TYPES.has(type)) {
          const values =
            type === "sent"
              ? { ...current, ...readPrivate(site.src(), snapshotFile(basename)) }
              : current;
          await prepare(page, registry, themes, values);
          page.data.missingPrivate.forEach((name: string) => missing.add(name));
        }
      }

      if (missing.size) {
        console.warn(`[private] Without a value in src/${PRIVATE_FILE}: ${[...missing].join(", ")}`);
      }
    });

    site.process([".html"], (pages) => {
      const themes = [...getThemes(site).keys()];

      for (const page of pages) {
        if (RESUME_TYPES.has(page.data.type)) {
          addPaper(page, themes);
        }
      }
    });

    // Templates are hot-reloaded by Lume, but the forms of the CMS are created
    // only once. Restart if a block was added, removed or changed its fields.
    const initial = fingerprint(registry);

    site.addEventListener("beforeUpdate", async ({ files }) => {
      if ([...(files ?? [])].some((file) => file.startsWith("/_components/"))) {
        if (fingerprint(await loadBlocks(site.src("_components"))) !== initial) {
          console.log("[blocks] Definitions changed, restarting…");
          reloadProcess();
        }
      }
    });
  };
}

async function prepare(
  page: Page,
  registry: BlockRegistry,
  themes: Map<string, string>,
  privateValues: PrivateValues,
) {
  const data = page.data as Data;
  const theme = data.theme ?? DEFAULT_THEME;
  const layout = themes.get(theme);

  if (!layout) {
    throw new Error(
      `Unknown theme "${theme}" in ${page.sourcePath}. Available: ${[...themes.keys()].join(", ")}`,
    );
  }

  // Copies of sent resumes already store the final data
  const resolved: ResolvedBlock[] = data.frozen
    ? data.blocks
    : resolveBlocks(data, { blocks: registry.blocks, library: data.library ?? {} });

  data.theme = theme;
  data.original ??= data.url;
  data.originalTheme ??= theme;
  data.layout = layout;

  // These two keep the references to the private values, so they can be stored in Git
  data.resolved = resolved;
  data.resolvedProfile = { ...data.profile, ...data.contact };

  const missing = new Set<string>();
  const fill = <T>(value: T) => fillPrivate(value, privateValues, missing);
  const blocks = fill(resolved);

  data.profile = fill(data.resolvedProfile);
  data.title = fill(data.title);
  data.documentTitle = [data.profile.name, data.title].filter(Boolean).join(" - ");
  data.missingPrivate = [...missing];
  data.blocks = await Promise.all(
    blocks.map(
      async (block): Promise<RenderedBlock> => ({
        type: block.type,
        html: await renderBlock(block, data, registry),
        data: block,
      }),
    ),
  );
}

async function renderBlock(block: ResolvedBlock, data: Data, registry: BlockRegistry) {
  try {
    const definition = registry.blocks.get(block.type);

    if (!definition) {
      throw new Error(`there is no block with this name`);
    }

    return await data.comp[definition.folder][block.type]({
      items: [],
      ...block,
      profile: data.profile,
    });
  } catch (error) {
    const { message } = error as Error;
    console.error(`[blocks] Error rendering "${block.type}" in ${data.url}: ${message}`);
    return `<pre class="block-error">Block "${escape(block.type)}": ${escape(message)}</pre>`;
  }
}

/** Add what all themes need: paper size, print styles and the toolbar */
function addPaper(page: Page, themes: string[]) {
  const { document } = page;
  const data = page.data as Data;
  const paper = data.paper === "Letter" ? "Letter" : "A4";
  const scale = Number(data.text_size) || 100;

  document.documentElement.setAttribute("data-paper", paper);
  document.documentElement.setAttribute(
    "style",
    `--accent:${escape(data.accent ?? DEFAULT_ACCENT)};--text-scale:${scale / 100}`,
  );
  document.head.insertAdjacentHTML(
    "beforeend",
    `<link rel="stylesheet" href="/styles/paper.css"><style>@page{size:${paper}}</style>`,
  );

  const base = data.original;
  const themeOptions = themes.map((name) => {
    const href = name === data.originalTheme ? base : `${base}themes/${name}/`;
    return `<option value="${escape(href)}"${name === data.theme ? " selected" : ""}>${escape(name)}</option>`;
  });

  document.body.insertAdjacentHTML(
    "afterbegin",
    `<nav class="toolbar" data-nosnippet>
      <a href="/" class="toolbar-home">← Dashboard</a>
      <strong>${escape(data.title ?? "")}</strong>
      ${data.type === "sent" ? `<span>Frozen copy, sent ${escape(String(data.sent_on))}</span>` : ""}
      <span id="page-count"></span>
      ${
        data.missingPrivate.length
          ? `<a class="toolbar-warning" href="/admin/document/private/edit" target="_top">Missing private data: ${escape(data.missingPrivate.join(", "))}</a>`
          : ""
      }
      <span class="toolbar-space"></span>
      ${
        data.type === "sent"
          ? ""
          : `<label class="toolbar-themes">Theme
               <select autocomplete="off" onchange="location.href = this.value">${themeOptions.join("")}</select>
             </label>
             <a class="toolbar-compare" href="${escape(base)}compare/">Compare</a>
             <a class="toolbar-edit" href="/admin?edit=${encodeURIComponent(`http://localhost${base}`)}">Edit</a>`
      }
      <button type="button" onclick="print()">Save as PDF</button>
    </nav>`,
  );
  document.body.insertAdjacentHTML("beforeend", `<script src="/scripts/paper.js"></script>`);
}
