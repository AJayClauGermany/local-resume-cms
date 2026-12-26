import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { findContent, freeName, makePrivate, migrate } from "../lib/content.ts";
import { commitContent, initPrivate, isPrivateIgnored } from "../lib/git.ts";
import { readPrivate } from "../lib/private.ts";
import { ContentStorage } from "../lib/storage.ts";

const tmp = mkdtempSync(join(tmpdir(), "resume-cms-"));
after(() => rmSync(tmp, { recursive: true }));

let root: string;
let src: string;

beforeEach(() => {
  root = mkdtempSync(join(tmp, "project-"));
  src = join(root, "src");
});

function write(path: string, content = "title: One\n") {
  mkdirSync(dirname(join(src, path)), { recursive: true });
  writeFileSync(join(src, path), content);
}

test("finds the content in both places", () => {
  write("sent/one.yml");
  write("private/sent/two.yml");

  assert.equal(findContent(src, "sent", "one"), "sent/one.yml");
  assert.equal(findContent(src, "sent", "two"), "private/sent/two.yml");
  assert.equal(findContent(src, "sent", "three"), undefined);
  assert.equal(freeName(src, "sent", "One"), "one-2");
  assert.equal(freeName(src, "sent", "Two"), "two-2");

  makePrivate(src, "sent", "one");
  makePrivate(src, "sent", "two");
  makePrivate(src, "sent", "three");
  assert.equal(findContent(src, "sent", "one"), "private/sent/one.yml");
  assert.ok(!existsSync(join(src, "sent/one.yml")));
});

test("the CMS stores each file in the place chosen in the form", async () => {
  write("resumes/one.yml");
  write("private/resumes/two.yml");
  const storage = new ContentStorage(src, "resumes");

  assert.deepEqual(
    (await Array.fromAsync(storage)).map(({ name, path }) => [name, path]),
    [["two.yml", "/private/resumes/two.yml"], ["one.yml", "/resumes/one.yml"]],
  );

  // To private. The checkbox isn't stored in the file
  const one = storage.get("one.yml");
  assert.deepEqual(await one.readData(), { title: "One" });
  await one.writeData({ title: "New", private: true });
  assert.equal(one.source.path, "/private/resumes/one.yml");
  assert.equal(readFileSync(join(src, "private/resumes/one.yml"), "utf8"), "title: New\n");
  assert.ok(!existsSync(join(src, "resumes/one.yml")));
  assert.deepEqual(await storage.get("one.yml").readData(), { title: "New", private: true });

  // And back
  await one.writeData({ title: "New", private: false });
  assert.equal(readFileSync(join(src, "resumes/one.yml"), "utf8"), "title: New\n");
  assert.ok(!existsSync(join(src, "private/resumes/one.yml")));

  // A new private file is never in the public folder
  await storage.get("three.yml").writeData({ title: "Three", private: true });
  assert.equal(findContent(src, "resumes", "three"), "private/resumes/three.yml");

  await assert.rejects(storage.rename("three.yml", "one.yml"), /already a file/);
  await storage.rename("three.yml", "four.yml");
  assert.equal(findContent(src, "resumes", "four"), "private/resumes/four.yml");
  await storage.delete("four.yml");
  assert.equal(findContent(src, "resumes", "four"), undefined);
});

test("moves the private data of the first version, without overwriting", (t) => {
  t.mock.method(console, "log", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  write("_private/data.yml", "values:\n  phone: '123456'\n");
  write("_private/sent/copy.yml", "values: {}\n");

  migrate(src);
  assert.deepEqual(readPrivate(src), { phone: "123456" });
  assert.ok(existsSync(join(src, "private/sent-values/copy.yml")));
  assert.ok(!existsSync(join(src, "_private")));

  write("_private/data.yml", "values:\n  phone: '999999'\n");
  migrate(src);
  assert.deepEqual(readPrivate(src), { phone: "123456" });
  assert.ok(existsSync(join(src, "_private/data.yml")));
  assert.equal(warn.mock.callCount(), 1);
});

test("commits the private folder only in its own repository", () => {
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const identify = (cwd: string) => {
    git(cwd, "config", "user.name", "Test");
    git(cwd, "config", "user.email", "test@example.com");
    git(cwd, "config", "commit.gpgsign", "false");
  };
  const secret = join(src, "private");
  write("resumes/one.yml");
  write("private/applications/acme.yml");
  git(root, "init", "-q");
  identify(root);

  assert.equal(isPrivateIgnored(root), false);
  assert.throws(() => initPrivate(root), /doesn't ignore/);
  writeFileSync(join(root, ".gitignore"), "src/private/\n");
  assert.equal(isPrivateIgnored(root), true);

  assert.match(commitContent(root), /Update resumes[^]*no history or backup/);
  assert.equal(git(root, "ls-files").trim(), "src/resumes/one.yml");

  assert.equal(initPrivate(root), true);
  assert.equal(initPrivate(root), false);
  identify(secret);
  assert.match(commitContent(root), /already saved[^]*Private folder: Saved as \w+: Update applications/);
  assert.equal(git(secret, "ls-files").trim(), "applications/acme.yml");
  assert.equal(git(root, "ls-files").trim(), "src/resumes/one.yml");
  assert.match(commitContent(root), /Private folder: Everything was already saved/);

  // Already committed by mistake
  git(secret, "status");
  rmSync(join(secret, ".git"), { recursive: true });
  git(root, "add", "--force", "src/private/applications/acme.yml");
  assert.equal(isPrivateIgnored(root), false);
});
