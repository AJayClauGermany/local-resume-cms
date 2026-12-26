/**
 * Application tracking. The timeline is the only source of truth: you append
 * what happened, and the status and the statistics are derived from it.
 */
import type { Data } from "./resolve.ts";

export type Stage = "draft" | "waiting" | "active" | "offer" | "closed";

interface EventType {
  label: string;
  /** New status of the application. Events without status don't change it */
  status?: string;
  stage?: Stage;
  /** The company answered something */
  response?: true;
  interview?: true;
}

export const EVENTS: Record<string, EventType> = {
  applied: { label: "I applied", status: "Applied", stage: "waiting" },
  "follow-up": { label: "I followed up" },
  reply: { label: "They replied", status: "In touch", stage: "active", response: true },
  screening: { label: "Screening call", status: "Screening", stage: "active", response: true },
  assessment: { label: "Assessment", status: "Assessment", stage: "active", response: true },
  interview: {
    label: "Interview",
    status: "Interviewing",
    stage: "active",
    response: true,
    interview: true,
  },
  offer: { label: "Offer", status: "Offer", stage: "offer", response: true },
  accepted: { label: "I accepted", status: "Accepted", stage: "closed" },
  rejected: { label: "They declined", status: "Rejected", stage: "closed", response: true },
  withdrawn: { label: "I withdrew", status: "Withdrawn", stage: "closed" },
  note: { label: "Note" },
};

export interface TimelineEvent {
  date?: string;
  event: string;
  label: string;
  note?: string;
}

export interface Tracking {
  status: string;
  stage: Stage;
  applied?: string;
  lastActivity?: string;
  responded: boolean;
  interviewed: boolean;
  /** Days between applying and the first response */
  responseDays?: number;
  /** Nothing has happened for a while and the ball is not with you */
  followUp: boolean;
  timeline: TimelineEvent[];
}

export function track(
  application: { timeline?: Data[] },
  { today = localToday(), followUpDays = 10 } = {},
): Tracking {
  const timeline: TimelineEvent[] = (application.timeline ?? [])
    .filter((item) => item?.event)
    .map((item) => ({
      date: isoDate(item.date),
      event: item.event,
      label: EVENTS[item.event]?.label ?? item.event,
      note: item.note,
    }))
    // Stable sort: events on the same day keep the order in which they were added
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  const applied = timeline.find(({ event }) => event === "applied")?.date;
  const last = timeline.findLast(({ event }) => EVENTS[event]?.status);
  const { status = "Draft", stage = "draft" } = last ? EVENTS[last.event] : {};
  const firstResponse = timeline.find(({ event }) => EVENTS[event]?.response);
  // Something scheduled for the future also counts, so it doesn't ask for a follow up
  const lastActivity = timeline.findLast(({ date }) => date)?.date;

  return {
    status,
    stage,
    applied,
    lastActivity,
    responded: !!firstResponse,
    interviewed: timeline.some(({ event }) => EVENTS[event]?.interview),
    responseDays:
      applied && firstResponse?.date ? daysBetween(applied, firstResponse.date) : undefined,
    followUp:
      (stage === "waiting" || stage === "active") &&
      !!lastActivity &&
      daysBetween(lastActivity, today) >= followUpDays,
    timeline,
  };
}

export interface Summary {
  sent: number;
  responses: number;
  interviews: number;
  /** 0-100, or undefined if nothing was sent yet */
  responseRate?: number;
}

export function summarize(applications: Tracking[]): Summary {
  const sent = applications.filter(({ stage }) => stage !== "draft");
  const responses = sent.filter(({ responded }) => responded).length;

  return {
    sent: sent.length,
    responses,
    interviews: sent.filter(({ interviewed }) => interviewed).length,
    responseRate: sent.length ? Math.round((responses / sent.length) * 100) : undefined,
  };
}

/** Dates in YAML can be Date (Lume), Temporal.PlainDate (LumeCMS) or string */
export function isoDate(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

/** The current day where the user is, not in UTC */
export function localToday(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}
