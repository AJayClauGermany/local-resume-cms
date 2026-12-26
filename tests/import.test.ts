import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "deno-std/yaml/parse.js";
import { strToU8, zipSync } from "fflate";
import { loadBlocks } from "../lib/blocks.ts";
import { convert } from "../lib/import/convert.ts";
import { readSource } from "../lib/import/formats.ts";
import { importResume } from "../lib/import/mod.ts";
import { htmlToMarkdown, plain, safeMarkdown, splitBullets, toDate, toPeriod } from "../lib/import/text.ts";
import type { Data } from "../lib/resolve.ts";

const registry = await loadBlocks(fileURLToPath(new URL("../src/_components", import.meta.url)));
const folders: string[] = [];
after(() => folders.forEach((dir) => rmSync(dir, { recursive: true })));

function folder() {
  const src = mkdtempSync(join(tmpdir(), "resume-cms-"));
  folders.push(src);
  const read = (path: string) => parse(readFileSync(join(src, path), "utf8")) as Data;
  const load = (name: string, content: unknown, options = {}) =>
    importResume(name, content instanceof Uint8Array ? content : strToU8(typeof content === "string" ? content : JSON.stringify(content)), { src, registry, ...options });
  return { src, read, load };
}

function entries(name: string, content: string | Data | Uint8Array, library: string) {
  const bytes = content instanceof Uint8Array ? content : strToU8(typeof content === "string" ? content : JSON.stringify(content));
  return convert(readSource(name, bytes)).entries.filter((entry) => entry.library === library).map(({ data }) => data);
}

const jsonResume = {
  basics: {
    name: "Ada Quill",
    label: "Engineer",
    email: "ada@example.com",
    phone: "+44 20 7946 0000",
    url: "https://ada.example.com",
    summary: "I build things.",
    location: { address: "1 Secret St", city: "Leeds", countryCode: "GB" },
    profiles: [{ network: "GitHub", username: "ada" }, { network: "Unknown", username: "ada" }],
  },
  work: [
    { name: "Globex", position: "Engineer", startDate: "2020-01-15", highlights: ["Cut costs"] },
    { name: "Initech", position: "Analyst", startDate: "2016", endDate: "2019-12", summary: "Reports.\n- Weekly\n- Monthly" },
  ],
  skills: [{ name: "Web", level: "Master", keywords: ["HTML", "CSS"] }],
  languages: [{ language: "English", fluency: "Native" }],
  references: [{ name: "Someone", reference: "Great" }],
};

test("reads dates in several formats", () => {
  const dates = ["2021", 2021, "2021-03-15", "Mar 2021", "March 15, 2021", "3/2021", "Present", "Summer 2021", new Date("2021-03-15")];
  assert.deepEqual(dates.map(toDate), ["2021", "2021", "2021-03", "2021-03", "2021-03", "2021-03", "", "Summer 2021", "2021-03"]);
  assert.deepEqual(toPeriod("March 2022 - Present"), { start: "2022-03", end: "" });
  assert.deepEqual(toPeriod("2010-2014"), { start: "2010", end: "2014" });
  assert.deepEqual(toPeriod("2020-01 – 2021-02"), { start: "2020-01", end: "2021-02" });
  assert.deepEqual(toPeriod("2020-01"), { end: "2020-01" });
});

test("converts rich text", () => {
  assert.equal(
    htmlToMarkdown('<p>Hi <strong>you</strong></p><ul><li><p>One</p><ul><li>Nested</li></ul></li><li><a href="javascript:x">Two</a></li></ul><script>x</script>'),
    "Hi **you**\n\n- One\n- Nested\n- Two",
  );
  assert.deepEqual(splitBullets("A\nb\n\n• one\n  more\n* two"), { paragraphs: ["A b"], bullets: ["one more", "two"] });
  assert.equal(plain("**a** [b](https://c.d) *e* snake_case_name 2 * 3 * 4"), "a b e snake_case_name 2 * 3 * 4");
  assert.equal(safeMarkdown("<img src=x onerror=y> <5 [a](javascript:b) [c](https://d.e)"), "\\<img src=x onerror=y> <5 [a] [c](https://d.e)");
});

test("imports JSON Resume, with the contact details out of Git", () => {
  const { read, load, src } = folder();
  assert.deepEqual(load("resume.json", jsonResume, { dryRun: true }).privateNames, ["email", "phone"]);
  assert.throws(() => read("_data/profile.yml")); // Nothing was written

  const { notes, resume } = load("resume.json", jsonResume);
  const profile = read("_data/profile.yml");
  assert.equal(profile.email, "$private.email");
  assert.equal(profile.location, "Leeds, GB");
  assert.deepEqual(profile.links, [{ url: "https://ada.example.com" }, { label: "GitHub", url: "https://github.com/ada" }]);
  assert.deepEqual(read("_private/data.yml").values, { email: "ada@example.com", phone: "+44 20 7946 0000" });
  assert.deepEqual(read("_data/library/experience/initech-analyst.yml"), {
    role: "Analyst",
    organization: "Initech",
    start: "2016",
    end: "2019-12",
    summary: "Reports.",
    highlights: [{ text: "Weekly" }, { text: "Monthly" }],
  });
  assert.deepEqual(
    read(`resumes/${resume}.yml`).blocks.map(({ type }: Data) => type),
    ["headline", "summary", "experience", "skills", "languages"],
  );
  assert.match(notes.join("\n"), /skills: level[^]*address[^]*references/);
  for (const file of ["_data/profile.yml", `resumes/${resume}.yml`]) {
    assert.doesNotMatch(readFileSync(join(src, file), "utf8"), /ada@|7946|Secret/);
  }
});

test("a second import doesn't change what you have", () => {
  const { read, load } = folder();
  load("resume.json", jsonResume);
  const before = read("_data/profile.yml");

  const again = load("resume.json", jsonResume);
  assert.deepEqual(again.files, ["resumes/imported-from-json-resume-2.yml"]);
  assert.equal(again.existing.length, 3);
  assert.equal(read(again.files[0]).blocks[2].only, undefined);

  // Other tool, other email and more jobs
  const zip = zipSync({
    "Profile.csv": strToU8('\ufeffFirst Name,Last Name,Headline,Geo Location\nAda,Quill,"Data, mostly",Leeds\n'),
    "Email Addresses.csv": strToU8("Email Address,Primary\nold@example.com,No\nada+li@example.com,Yes\n"),
    "Positions.csv": strToU8('Company Name,Title,Description,Location,Started On,Finished On\nUmbrella,Lead,"Did ""it""\n• One",,Jan 2010,Feb 2012\n'),
    "Skills.csv": strToU8("Name\nSQL\nPython\n"),
    "messages.csv": strToU8("FROM\nSomeone\n"),
  });
  const linkedin = load("export.zip", zip);
  const resume = read(`resumes/${linkedin.resume}.yml`);

  assert.deepEqual(read("_data/profile.yml"), before);
  assert.deepEqual(linkedin.privateNames, ["email_linkedin"]);
  assert.deepEqual(resume.contact, { email: "$private.email_linkedin", location: "Leeds" });
  assert.equal(resume.blocks[0].headline, "Data, mostly");
  assert.deepEqual(resume.blocks[1].only, ["umbrella-lead"]);
  assert.deepEqual(read("_data/library/experience/umbrella-lead.yml"), {
    role: "Lead", organization: "Umbrella", start: "2010-01", end: "2012-02", summary: 'Did "it"', highlights: [{ text: "One" }],
  });
  assert.deepEqual(read("_data/library/skills/skills.yml").skills, ["SQL", "Python"]);
});

test("imports RenderCV, keeping the order and the unknown sections", () => {
  const source = readSource("cv.yaml", strToU8(`
cv:
  name: Ada
  phone: tel:+44-20-7946-0000
  social_networks: [{ network: LinkedIn, username: ada }]
  sections:
    skills: [{ label: Languages, details: "Go, C (89, 99), SQL" }]
    experience:
      - { company: Globex, position: Engineer, start_date: 2020-01-15, end_date: present, highlights: ["**Cut** costs"] }
    projects: [{ name: "[Tool](https://tool.dev)", date: 2021 }]
    invited_talks: [{ bullet: One }, { bullet: Two }]
`));
  const { blocks, contact, entries, profile } = convert(source);
  assert.equal(contact.phone, "+44-20-7946-0000");
  assert.equal(profile.links[0].url, "https://linkedin.com/in/ada");
  assert.deepEqual(blocks.map(({ type, title }) => title ?? type), ["headline", "Skills", "Experience", "Projects", "Invited talks"]);
  assert.equal(blocks[4].text, "- One\n- Two");
  assert.deepEqual(entries.map(({ data }) => data), [
    { role: "Engineer", organization: "Globex", start: "2020-01", highlights: [{ text: "**Cut** costs" }] },
    { name: "Tool", url: "https://tool.dev", date: "2021" },
    { name: "Languages", skills: ["Go", "C (89, 99)", "SQL"], order: 1 },
  ]);
});

test("imports YAMLResume", () => {
  const [work] = entries("resume.yml", "content:\n  basics: { name: Ada, headline: Dev }\n  work:\n    - name: Globex\n      position: Dev\n      startDate: Sep 1, 2016\n      endDate:\n      summary: |\n        - One\n        - Two\n", "experience");
  assert.deepEqual(work, { role: "Dev", organization: "Globex", start: "2016-09", highlights: [{ text: "One" }, { text: "Two" }] });
});

test("imports both versions of Reactive Resume", () => {
  const { load, read } = folder();
  const { resume } = load("current.json", {
    basics: { name: "Ada", headline: "Dev", website: { url: "https://ada.dev" }, customFields: [] },
    summary: { title: "", hidden: false, content: "<p>Hi</p>" },
    sections: {
      experience: { title: "Jobs", items: [
        { hidden: false, company: "Globex", position: "", period: "2018 - Present", description: "", roles: [
          { position: "Lead", period: "2021 - Present", description: "<ul><li>A</li></ul>" },
          { position: "Dev", period: "2018 - 2020", dates: { start: "2018-02", end: "2020-11", present: false }, description: "" },
        ] },
        { hidden: true, company: "Old", position: "Intern", period: "2010", description: "" },
      ] },
      education: { title: "", items: [{ school: "Uni", degree: "BSc", area: "Maths", period: "2010 - 2014", description: "" }] },
    },
    customSections: [],
    metadata: { layout: { pages: [{ main: ["education", "experience"], sidebar: ["summary"] }] } },
  });
  const { blocks } = read(`resumes/${resume}.yml`);
  assert.deepEqual(blocks.map(({ type }: Data) => type), ["headline", "education", "experience", "summary"]);
  assert.deepEqual(blocks[2], { type: "experience", title: "Jobs", only: ["globex-lead", "globex-dev"] });
  assert.equal(read("_data/library/experience/globex-dev.yml").start, "2018-02");
  assert.equal(read("_data/library/experience/old-intern.yml").end, "2010");

  const v4 = {
    basics: { name: "Ada", url: { href: "https://ada.dev" }, customFields: [] },
    sections: {
      summary: { name: "Summary", visible: true, content: "<p>Hi</p>" },
      experience: { name: "Experience", items: [{ visible: true, company: "Globex", position: "Dev", date: "Jan 2020 - Mar 2021", summary: "<p>Built</p>", url: { href: "" } }] },
      custom: { abc: { id: "abc", name: "Talks", items: [{ name: "Tables", date: "2020", summary: "<p>Good</p>" }] } },
    },
    metadata: { layout: [[["custom.abc", "experience"], []]] },
  };
  const converted = convert(readSource("v4.json", strToU8(JSON.stringify(v4))));
  assert.deepEqual(converted.blocks.map(({ type }) => type), ["headline", "text", "experience", "summary"]);
  assert.equal(converted.blocks[1].text, "**Tables** (2020)\n\nGood");
  assert.deepEqual(converted.entries[0].data, { role: "Dev", organization: "Globex", start: "2020-01", end: "2021-03", summary: "Built" });
});

test("explains why a file can't be imported", () => {
  const read = (name: string, content: string | Uint8Array) => () => readSource(name, typeof content === "string" ? strToU8(content) : content);
  assert.throws(read("a.json", "{"), /isn't a valid JSON/);
  assert.throws(read("a.json", '{"a":1}'), /isn't supported.*RenderCV/);
  assert.throws(read("a.zip", zipSync({ "a.csv": strToU8("a") })), /isn't a LinkedIn data export/);
  assert.throws(read("a.zip", "PKbroken"), /can't be read/);
});
