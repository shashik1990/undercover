import type { Outcome, Status } from "./api";

export const STATUS_LABELS: Record<Status, string> = {
  waiting: "Waiting",
  in_progress: "In progress",
  awaiting_signoff: "Waiting for sign-off",
  decided: "Decided",
};

export const OUTCOME_LABELS: Record<Outcome, string> = {
  approve: "Approved",
  decline: "Declined",
  refer: "Referred",
};

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export function money(amount: number) {
  return dollars.format(amount);
}

/** Formats a date such as 2026-06-18, or a timestamp, as Jun 18, 2026. */
export function date(value: string) {
  const day = value.includes("T") ? value : `${value}T00:00:00`;
  return new Date(day).toLocaleDateString("en-US", { dateStyle: "medium" });
}

/** Turns a code such as trip_delay into Trip delay. */
export function label(code: string) {
  const words = code.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function time(value: string) {
  return new Date(value).toLocaleTimeString("en-US", { timeStyle: "medium" });
}
