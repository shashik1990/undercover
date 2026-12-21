import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { approval, claim, stepOf, stubBackend } from "./fixtures";

const CLAIM = "/api/claims/CLM-1001";
const STEPS = `${CLAIM}/steps`;
const waitingForSignOff = {
  ...claim,
  status: "awaiting_signoff",
  decision: approval,
};

beforeEach(() => {
  window.location.hash = "#/claims/CLM-1001";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.location.hash = "";
});

it("adds the agent's steps as it works, without a refresh", async () => {
  vi.useFakeTimers();
  const inProgress = { ...claim, status: "in_progress" };
  stubBackend({ [CLAIM]: inProgress });
  render(<App />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("The agent is getting started.")).toBeDefined();

  stubBackend({
    [CLAIM]: inProgress,
    [STEPS]: [
      stepOf(1, "tool_call", "get_claim", "{}"),
      stepOf(2, "tool_call", "get_policy", "{}"),
      stepOf(3, "tool_result", "get_policy", "Premium"),
    ],
  });
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(
    screen.getAllByRole("listitem").map((li) => li.querySelector("div")),
  ).toMatchObject([
    { textContent: "Read the claimWorking" },
    { textContent: "Read the policyWhat it readPremium" },
  ]);
});

it("shows a refused payment and the agent's last message", async () => {
  stubBackend({
    [CLAIM]: waitingForSignOff,
    [STEPS]: [
      stepOf(1, "tool_call", "pay_claim", '{"amount": 1500}'),
      stepOf(2, "tool_result", "pay_claim", "Refused: it needs a sign-off."),
      stepOf(3, "message", "agent", "A handler will release the payment."),
    ],
  });
  render(<App />);
  expect(await screen.findByText("Asked to pay $1,500.00")).toBeDefined();
  expect(screen.getByText("Refused: it needs a sign-off.")).toBeDefined();
  expect(screen.getByText("A handler will release the payment.")).toBeDefined();
});

it("signs off a claim and shows who signed and the payment", async () => {
  stubBackend({ [CLAIM]: waitingForSignOff });
  render(<App />);
  const button = await screen.findByRole("button", {
    name: "Sign off and pay $1,500.00",
  });
  expect(button).toHaveProperty("disabled", true);
  fireEvent.change(screen.getByLabelText("Handler"), {
    target: { value: "HND-02" },
  });

  const at = "2026-12-22T12:00:00+00:00";
  const signedOff = {
    ...waitingForSignOff,
    status: "decided",
    signoff: {
      handler_id: "HND-02",
      handler_name: "Marcus Oyelaran",
      signed_off_at: at,
    },
    payment: { amount: 1500, paid_at: at },
  };
  const fetch = stubBackend({
    [CLAIM]: signedOff,
    [`POST ${CLAIM}/signoff`]: signedOff,
  });
  fireEvent.click(button);
  expect(
    await screen.findByText("Marcus Oyelaran, Dec 22, 2026"),
  ).toBeDefined();
  expect(screen.getByText("$1,500.00 paid on Dec 22, 2026")).toBeDefined();
  expect(screen.queryByRole("button")).toBeNull();
  expect(fetch).toHaveBeenCalledWith(
    `${CLAIM}/signoff`,
    expect.objectContaining({ body: '{"handler_id":"HND-02"}' }),
  );
});

it("says when a sign-off is refused", async () => {
  stubBackend({ [CLAIM]: waitingForSignOff });
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Handler"), {
    target: { value: "HND-01" },
  });
  fireEvent.click(screen.getByRole("button"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "The sign-off didn't go through. Try again.",
  );
});

it("shows the agent's instructions with no way to edit them", async () => {
  window.location.hash = "#/instructions";
  stubBackend({ "/api/instructions": { text: "Decide the claim." } });
  render(<App />);
  expect(await screen.findByText("Decide the claim.")).toBeDefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
