import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveBlocks, type Data } from "../lib/resolve.ts";

const blocks = new Map([
  ["experience", { type: "experience", library: "experience" }],
  ["summary", { type: "summary" }],
]);

const library = {
  experience: {
    old: { role: "Junior", start: 2012, end: 2014 },
    current: {
      role: "Lead",
      start: "2020-05",
      highlights: [{ text: "Any" }, { text: "UI", tags: ["Frontend"] }, { text: "API", tags: ["backend"] }],
    },
    middle: { role: "Senior", start: "2014-02", end: "2020-04", tags: ["backend"] },
  },
};

const resolve = (resume: Data) => resolveBlocks(resume, { blocks, library });
const ids = (resume: Data) => resolve(resume)[0].items?.map(({ id }) => id);

test("without focus shows everything, ongoing first and then the most recent", () => {
  assert.deepEqual(ids({ blocks: [{ type: "experience" }] }), ["current", "middle", "old"]);
});

test("the focus filters entries and highlights, ignoring the case", () => {
  const [block] = resolve({ focus: ["frontend"], blocks: [{ type: "experience" }] });
  assert.deepEqual(block.items?.map(({ id }) => id), ["current", "old"]);
  assert.deepEqual(
    block.items?.[0].highlights.map(({ text }: Data) => text),
    ["Any", "UI"],
  );
});

test("a manual selection keeps its order and ignores the tags of the entries", () => {
  const only = ["old", "middle", "removed"];
  assert.deepEqual(ids({ focus: ["frontend"], blocks: [{ type: "experience", only }] }), ["old", "middle"]);
});

test("limits the entries", () => {
  assert.deepEqual(ids({ blocks: [{ type: "experience", limit: 1 }] }), ["current"]);
});

test("entries with order go first", () => {
  const library = { experience: { a: { order: 2 }, b: { end: 2024 }, c: { order: 1 } } };
  const [block] = resolveBlocks({ blocks: [{ type: "experience" }] }, { blocks, library });
  assert.deepEqual(block.items?.map(({ id }) => id), ["c", "a", "b"]);
});

test("skips hidden blocks and removes the internal options", () => {
  assert.deepEqual(resolve({ blocks: [{ type: "summary", text: "Hi", hidden: false }, { type: "summary", hidden: true }] }), [
    { type: "summary", text: "Hi" },
  ]);
});

test("doesn't modify the source data", () => {
  const copy = structuredClone(library);
  resolve({ focus: ["frontend"], blocks: [{ type: "experience" }] });
  assert.deepEqual(library, copy);
});
