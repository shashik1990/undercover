import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { approval, claim, stubBackend, summaryOf } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.location.hash = "";
});

function open(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

it("lists the queue with a count for each status", async () => {
  stubBackend({
    "/api/claims": [
      summaryOf({}),
      summaryOf({ claim_id: "CLM-1002", status: "in_progress" }),
      summaryOf({
        claim_id: "CLM-1003",
        status: "decided",
        outcome: "approve",
        payout: 420,
      }),
      summaryOf({
        claim_id: "CLM-1004",
        status: "decided",
        outcome: "refer",
        payout: 0,
      }),
    ],
  });
  open("");
  const counts = await screen.findByRole("list", { name: "Claims by status" });
  expect(
    within(counts)
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["1Waiting", "1In progress", "0Waiting for sign-off", "2Decided"]);
  expect(screen.getByText("$420.00")).toBeDefined();
  expect(screen.getByText("Referred")).toBeDefined();
  expect(screen.queryByText("$0.00")).toBeNull();
});

it("opens a claim from the queue", async () => {
  stubBackend({
    "/api/claims": [summaryOf({})],
    "/api/claims/CLM-1001": claim,
  });
  open("");
  const link = await screen.findByRole("link", { name: "CLM-1001" });
  expect(link.getAttribute("href")).toBe("#/claims/CLM-1001");
  window.location.hash = "#/claims/CLM-1001";
  fireEvent(window, new HashChangeEvent("hashchange"));
  expect(await screen.findByText(claim.story)).toBeDefined();
});

it("shows a claim without a decision in full", async () => {
  stubBackend({ "/api/claims/CLM-1001": claim });
  open("#/claims/CLM-1001");
  expect(
    await screen.findByText("The agent hasn't worked on this claim yet."),
  ).toBeDefined();
  expect(await screen.findByText("UnderCover Premium")).toBeDefined();
  expect(await screen.findByText("maya.patel@example.com")).toBeDefined();
  expect(await screen.findByText("Checked bag arrived late")).toBeDefined();
  expect(screen.getByText("Airport hotel")).toBeDefined();
  expect(screen.getByText("Total paid: $245.00.")).toBeDefined();
  expect(screen.getByText("$340.00")).toBeDefined();
});

it("shows a paid decision with its reason and policy section", async () => {
  stubBackend({
    "/api/claims/CLM-1001": {
      ...claim,
      status: "decided",
      decision: { ...approval, payout: 340 },
      payment: { amount: 340, paid_at: "2026-12-22T12:00:00+00:00" },
    },
  });
  open("#/claims/CLM-1001");
  expect(await screen.findByText(approval.reason)).toBeDefined();
  expect(screen.getByText("Approved")).toBeDefined();
  expect(screen.getByText("3. Trip Delay")).toBeDefined();
  expect(screen.getByText("$340.00 paid on Dec 22, 2026")).toBeDefined();
});

it("shows a declined claim with no payment", async () => {
  stubBackend({
    "/api/claims/CLM-1001": {
      ...claim,
      status: "decided",
      decision: { ...approval, outcome: "decline", payout: 0 },
    },
  });
  open("#/claims/CLM-1001");
  expect(await screen.findByText("Declined")).toBeDefined();
  expect(screen.queryByText("Payment")).toBeNull();
});

it("says when the backend can't be reached, then recovers", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  open("");
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("This can't be loaded right now.")).toBeDefined();
  stubBackend({ "/api/claims": [summaryOf({})] });
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getByText("Maya Patel")).toBeDefined();
});
