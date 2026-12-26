import assert from "node:assert/strict";
import { test } from "node:test";
import { summarize, track } from "../lib/applications.ts";

const today = "2026-03-20";
const run = (...events: [string, string][]) =>
  track({ timeline: events.map(([date, event]) => ({ date, event })) }, { today, followUpDays: 10 });

test("without events it's a draft", () => {
  assert.equal(run().status, "Draft");
  assert.equal(track({}).status, "Draft");
});

test("the status comes from the last event by date, not by position", () => {
  const { status, applied, responseDays } = run(["2026-03-15", "interview"], ["2026-03-01", "applied"], ["2026-03-05", "reply"]);
  assert.equal(status, "Interviewing");
  assert.equal(applied, "2026-03-01");
  assert.equal(responseDays, 4);
});

test("notes and follow ups don't change the status, but count as activity", () => {
  const result = run(["2026-03-01", "applied"], ["2026-03-15", "follow-up"]);
  assert.equal(result.status, "Applied");
  assert.equal(result.followUp, false);
});

test("suggests a follow up only if the application is open", () => {
  assert.equal(run(["2026-03-10", "applied"]).followUp, true);
  assert.equal(run(["2026-03-11", "applied"]).followUp, false);
  assert.equal(run(["2026-03-01", "applied"], ["2026-03-02", "rejected"]).followUp, false);
  assert.equal(run(["2026-03-01", "applied"], ["2026-04-02", "interview"]).followUp, false);
});

test("accepts dates parsed by Lume", () => {
  assert.equal(track({ timeline: [{ date: new Date("2026-03-01"), event: "applied" }] }).applied, "2026-03-01");
});

test("the statistics ignore drafts", () => {
  const draft = run();
  const waiting = run(["2026-03-01", "applied"]);
  const rejected = run(["2026-03-01", "applied"], ["2026-03-02", "rejected"]);
  assert.deepEqual(summarize([draft, waiting, rejected]), { sent: 2, responses: 1, interviews: 0, responseRate: 50 });
  assert.equal(summarize([draft]).responseRate, undefined);
});
