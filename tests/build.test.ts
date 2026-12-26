/** Builds the site with the example content */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { findExamples, MANIFEST } from "../lib/examples.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
// Inside node_modules, to be ignored by Git and by the watcher of Lume
const dest = mkdtempSync(join(root, "node_modules/.test-"));
after(() => rmSync(dest, { recursive: true }));

test("the list of example files is up to date", () => {
  const files = Object.keys(JSON.parse(readFileSync(MANIFEST, "utf8")));
  assert.deepEqual(findExamples(join(root, "src")), files, "Run: node scripts/update-examples.ts");
});

/** A value of each field of the frontend resume */
const FRONTEND = [
  ...["Jordan Rivera", "Senior Frontend Engineer", "Portland, OR", "jordanrivera.example.com", "GitHub"],
  "9 years of experience",
  ...["Software Engineer", "Fabrikam Health", "Seattle, WA", "Sep 2018 – Mar 2022", "used by 300+ clinics"],
  ...["Tidepool", "accessible data tables", "tidepool.example.com", "May 2024", "Web Components"],
  ...["Languages", "Playwright"],
  ...["Tables for everyone", "Frontend Days"],
  ...["BSc Computer Science", "Oregon Coast University", "2012 – 2016"],
];

function build(cwd: string, output: string): string {
  return execFileSync(
    process.execPath,
    [join(root, "node_modules/.bin/lume"), "build", "--dest", output],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

test("builds the example site", () => {
  const output = build(root, dest.slice(root.length));
  const read = (path: string) => readFileSync(join(dest, path), "utf8");

  assert.doesNotMatch(output, /\[blocks\]|ERROR/);

  // Tailored by focus
  const frontend = read("resumes/frontend-engineer/index.html");
  assert.match(frontend, /customer dashboard/);
  assert.doesNotMatch(frontend, /event-driven services/);
  assert.doesNotMatch(frontend, /block-error/);
  assert.match(frontend, /@page\{size:A4\}/);

  // A theme in TSX falls back to the template of the custom blocks
  const backend = read("resumes/backend-engineer/index.html");
  assert.match(backend, /class="sheet ledger"/);
  assert.match(backend, /class="key-numbers"/);
  assert.match(read("styles/blocks.css"), /\.key-numbers/);

  // Attributify
  assert.match(read("styles/uno.css"), /\[text~="sm"\]/);

  // All themes print all the content
  const themes = readdirSync(join(root, "src/_includes/themes")).map((file) => file.replace(/\.\w+$/, ""));
  assert.ok(themes.length > 1);

  for (const theme of themes) {
    const folder = theme === "classic" ? "" : `themes/${theme}/`;
    const text = read(`resumes/frontend-engineer/${folder}index.html`)
      .replace(/^[^]*<main/, "<main")
      .replace(/<[^>]+>/g, " ");

    for (const value of FRONTEND) {
      assert.ok(text.includes(value), `The theme "${theme}" doesn't print "${value}"`);
    }
  }
  assert.ok(existsSync(join(dest, "sent/2026-12-01-adventure-works-frontend-engineer/index.html")));
  assert.match(read("index.html"), /Adventure Works/);
});

test("builds the private content like the public one, and nothing else of that folder", () => {
  const project = join(dest, "project");
  const output = join(project, "_site");
  const src = join(project, "src");
  const secret = join(src, "private");
  for (const path of ["_config.ts", "uno.config.ts", "tsconfig.json", "package.json", "lib", "src"]) {
    cpSync(join(root, path), join(project, path), {
      recursive: true,
      filter: (path) => path !== join(root, "src/private"),
    });
  }

  mkdirSync(join(secret, "resumes"), { recursive: true });
  mkdirSync(join(secret, "sent-values"));
  mkdirSync(join(secret, ".git"));
  renameSync(join(src, "applications"), join(secret, "applications"));
  renameSync(join(src, "sent"), join(secret, "sent"));
  renameSync(join(src, "resumes/frontend-engineer.yml"), join(secret, "resumes/frontend-engineer.yml"));
  for (const file of ["data.yml", "sent-values/copy.yml", "README.md", ".git/x.md"]) {
    writeFileSync(join(secret, file), "values:\n  email: secret@example.com\n");
  }

  assert.doesNotMatch(build(project, "_site"), /\[blocks\]|ERROR/);
  assert.ok(!existsSync(join(output, "private")));
  assert.deepEqual(readdirSync(join(output, "resumes")).sort(), ["backend-engineer", "frontend-engineer"]);
  assert.ok(existsSync(join(output, "resumes/frontend-engineer/themes/plain/index.html")));
  assert.ok(existsSync(join(output, "sent/2026-12-01-adventure-works-frontend-engineer/index.html")));
  assert.match(readFileSync(join(output, "index.html"), "utf8"), /applications\/adventure-works-frontend-engineer/);
});
