import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { loadBlocks } from "../lib/blocks.ts";
import { readCdnFile } from "../lib/cdn.ts";
import { fillLists, withLabels } from "../lib/cms.ts";
import { formatDate, formatRange, shortUrl } from "../lib/format.ts";
import { commitContent } from "../lib/git.ts";
import { guard } from "../lib/local_only.ts";
import { fillPattern, slug, uniqueName } from "../lib/names.ts";
import { tidy, toYaml } from "../lib/yaml.ts";

const tmp = mkdtempSync(join(tmpdir(), "resume-cms-"));
after(() => rmSync(tmp, { recursive: true }));

test("formats dates without shifting them to the local timezone", () => {
  assert.equal(formatDate("2024-03"), "Mar 2024");
  assert.equal(formatDate(2024), "2024");
  assert.equal(formatDate(new Date("2024-03-01")), "Mar 1, 2024");
  assert.equal(formatDate("Summer 2020"), "Summer 2020");
  assert.equal(formatRange({ start: "2021-03" }), "Mar 2021 – Present");
  assert.equal(formatRange({ end: 2016 }), "2016");
  assert.equal(formatRange({ start: "2016-08", end: "2016-08" }), "Aug 2016");
  assert.equal(shortUrl("https://www.example.com/me/"), "example.com/me");
});

test("tidy removes empty values, but keeps false and 0", () => {
  assert.deepEqual(tidy({ a: "", b: [], c: [{ d: null }, { e: 0 }], f: false, g: {} }), { c: [{ e: 0 }], f: false });
  assert.equal(toYaml({ date: new Date("2024-03-01"), skip: undefined }), "date: '2024-03-01'\n");
});

test("creates safe and unique file names", () => {
  assert.equal(slug("Coho & Söns / UI"), "coho-sons-ui");
  assert.equal(fillPattern("{company}-{role}", { company: "Acme" }), "Acme-");
  assert.equal(uniqueName(tmp, "Acme"), "acme");
  writeFileSync(join(tmp, "acme.yml"), "");
  assert.equal(uniqueName(tmp, "Acme"), "acme-2");
});

test("prepares the fields of the forms", () => {
  assert.deepEqual(withLabels(["start_date: text!", "url: url"]), [
    { name: "start_date", type: "text", attributes: { required: true }, label: "Start date" },
    { name: "url", type: "url", label: "URL" },
  ]);

  const data = { blocks: [{ type: "a" }] };
  const inner = { name: "a", fields: [{ name: "list", type: "object-list", fields: [] }] };
  fillLists([{ name: "blocks", type: "choose-list", fields: [inner] }], data);
  assert.deepEqual(data, { blocks: [{ type: "a", list: [] }] });
});

test("loads blocks: custom ones win and broken ones are skipped", async () => {
  const dir = join(tmp, "_components");
  mkdirSync(join(dir, "blocks"), { recursive: true });
  mkdirSync(join(dir, "custom/folder"), { recursive: true });
  writeFileSync(join(dir, "blocks/one.pug"), "---\nblock:\n  label: Original\n---\np");
  writeFileSync(join(dir, "blocks/orphan.pug"), "---\nblock:\n  library: nothing\n---\np");
  writeFileSync(join(dir, "custom/one.ts"), "export const block = { label: 'Mine' }; export default () => '';");
  writeFileSync(join(dir, "custom/folder/comp.vto"), "<p>");
  writeFileSync(join(dir, "custom/bad.pug"), "---\nblock:\n  fields: ['items: list']\n---\np");
  writeFileSync(join(dir, "custom/broken.js"), "export const = 1");

  const { blocks, errors } = await loadBlocks(dir);
  assert.deepEqual([...blocks.keys()].sort(), ["folder", "one"]);
  assert.equal(blocks.get("one")?.label, "Mine");
  assert.equal(blocks.get("one")?.folder, "custom");
  assert.equal(errors.length, 3);
});

test("rejects requests from other sites", async () => {
  const status = async (url: string, init?: RequestInit, loopback = true) => {
    const response = await guard(loopback)(
      new Request(url, init),
      async () => new Response("ok", { headers: { "access-control-allow-origin": "*" } }),
      {} as never,
    );
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    return response.status;
  };
  const post = (origin: string) => ({ method: "POST", headers: { origin } });

  assert.equal(await status("http://localhost:3000/"), 200);
  assert.equal(await status("http://evil.com/"), 403);
  assert.equal(await status("http://192.168.1.2/", {}, false), 200);
  assert.equal(await status("http://localhost:3000/", post("http://localhost:3000")), 200);
  assert.equal(await status("http://localhost:3000/", post("https://evil.com")), 403);
  assert.equal(await status("http://localhost:3000/", post("null")), 403);
});

test("serves only the CDN files used by the CMS", async () => {
  assert.ok(await readCdnFile("npm/@phosphor-icons/core@2.1.1/assets/regular/user.svg"));
  assert.equal(await readCdnFile("npm/other@1.0.0/file.svg"), undefined);
  assert.equal(await readCdnFile("npm/@phosphor-icons/core@2.1.1/assets/regular/../../package.json"), undefined);
});

test("commits only the content, without private values", () => {
  const cwd = join(tmp, "repo");
  mkdirSync(join(cwd, "src/resumes"), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(cwd, "src/resumes/one.yml"), "title: One\n");
  writeFileSync(join(cwd, "code.ts"), "");
  git("add", "code.ts");

  assert.match(commitContent(cwd), /Saved as \w+: Update resumes/);
  assert.equal(git("show", "--name-only", "--format=").trim(), "src/resumes/one.yml");
  assert.equal(git("status", "--porcelain").trim(), "A  code.ts");
  assert.equal(commitContent(cwd), "Everything was already saved.");

  // It works with ignored folders, but not with private values
  mkdirSync(join(cwd, "src/sent"));
  mkdirSync(join(cwd, "src/_private"));
  writeFileSync(join(cwd, ".gitignore"), "src/_private/\nsrc/sent/\n");
  writeFileSync(join(cwd, "src/sent/copy.yml"), "title: Copy\n");
  writeFileSync(join(cwd, "src/_private/data.yml"), "values:\n  phone: +1 555 0100\n");
  writeFileSync(join(cwd, "src/resumes/two.yml"), "phone: (+1) 555-0100\n");
  const refused = commitContent(cwd);
  assert.match(refused, /two\.yml: write \$private\.phone/);
  assert.doesNotMatch(refused, /555/);
  assert.match(git("status", "--porcelain"), /\?\? src\/resumes\/two\.yml/);

  writeFileSync(join(cwd, "src/resumes/two.yml"), "phone: $private.phone\n");
  assert.match(commitContent(cwd), /Update resumes/);
  assert.equal(git("show", "--name-only", "--format=").trim(), "src/resumes/two.yml");
});
