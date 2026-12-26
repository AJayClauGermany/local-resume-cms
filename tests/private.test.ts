import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type Site from "@lumeland/core/site.ts";
import { findContent } from "../lib/content.ts";
import { fillPrivate, findLeaks, findReferences, privateName, readPrivate, writePrivate } from "../lib/private.ts";
import { freezeResume } from "../lib/tracker.ts";

const root = mkdtempSync(join(tmpdir(), "resume-cms-"));
const src = join(root, "src");
mkdirSync(src);
after(() => rmSync(root, { recursive: true }));

test("replaces the references at any depth, without changing the original", () => {
  const data = { email: "$private.email", links: [{ url: "https://x.com/$private.user." }], n: 1 };
  const missing = new Set<string>();

  assert.deepEqual(fillPrivate(data, { email: "me@example.com" }, missing), {
    email: "me@example.com",
    links: [{ url: "https://x.com/." }],
    n: 1,
  });
  assert.deepEqual([...missing], ["user"]);
  assert.equal(data.email, "$private.email");
  assert.deepEqual([...findReferences(data)], ["email", "user"]);
  assert.equal(fillPrivate("$private.constructor", {}), "");
  assert.equal(privateName(" LinkedIn email "), "LinkedIn_email");
});

test("reads values as text and tolerates a missing file", () => {
  assert.deepEqual(readPrivate(src), {});
  writePrivate(src, { phone: "0015550100", email: "me@example.com" });
  assert.deepEqual(readPrivate(src), { phone: "0015550100", email: "me@example.com" });
});

test("finds private values pasted in other files", () => {
  writeFileSync(join(root, "a.yml"), "Call 001 555-0100 or write to ME@example.com");
  writeFileSync(join(root, "b.yml"), "id: 90015550100");
  assert.deepEqual(findLeaks(root, ["a.yml", "b.yml", "deleted.yml", "src"]), [
    { file: "a.yml", name: "phone" },
    { file: "a.yml", name: "email" },
  ]);
});

test("the copy of a sent resume doesn't have the private values", () => {
  const resume = {
    type: "resume",
    basename: "one",
    title: "One",
    resolvedProfile: { name: "Me", email: "$private.email" },
    resolved: [{ type: "headline" }],
  };
  const site = { pages: [{ data: resume }], src: (...path: string[]) => join(src, ...path) } as unknown as Site;
  const timeline = [{ event: "applied", date: "2026-01-02" }];
  const name = freezeResume(site, { company: "Acme", role: "Dev", resume: "one", timeline });

  assert.equal(name, "2026-01-02-acme-dev");
  // Private if the application or the resume are, and the name is unique among both places
  const other = freezeResume(site, { company: "Acme", role: "Dev", resume: "one", timeline, private: true });
  assert.equal(findContent(src, "sent", other!), "private/sent/2026-01-02-acme-dev-2.yml");
  Object.assign(resume, { isPrivate: true });
  const third = freezeResume(site, { company: "Acme", role: "Dev", resume: "one", timeline, private: false });
  assert.equal(findContent(src, "sent", third!), "private/sent/2026-01-02-acme-dev-3.yml");
  assert.match(readFileSync(join(src, `sent/${name}.yml`), "utf8"), /email: \$private\.email/);
  // The current values are stored apart, only the used ones
  assert.deepEqual(readPrivate(src, `private/sent-values/${name}.yml`), { email: "me@example.com" });
});
