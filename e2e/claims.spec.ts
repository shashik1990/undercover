import { type APIRequestContext, expect, test } from "@playwright/test";

/** Plays the agent's part through the API, so no test calls a model. */
async function send(
  request: APIRequestContext,
  path: string,
  data: Record<string, unknown>,
) {
  const response = await request.post(`/api/claims/${path}`, { data });
  expect(response.ok()).toBe(true);
}

test("a handler opens a claim from the queue", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("tbody tr")).toHaveCount(25);
  await page.getByRole("link", { name: "CLM-1005" }).click();
  await expect(
    page.getByRole("heading", { name: "Passport eaten by a giraffe" }),
  ).toBeVisible();
  await expect(page.getByText("oliver.grant@example.com")).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Claims queue" }),
  ).toBeVisible();
});

test("the agent's steps and decision appear without a refresh", async ({
  page,
  request,
}) => {
  await page.goto("/#/claims/CLM-1001");
  await expect(page.getByText("The agent hasn't worked on")).toBeVisible();

  await send(request, "CLM-1001/start", { thread_id: "e2e" });
  const step = { kind: "tool_call", name: "get_claim", content: "{}" };
  await send(request, "CLM-1001/steps", step);
  await expect(page.getByText("In progress")).toBeVisible();
  await expect(page.getByText("Read the claim")).toBeVisible();

  await send(request, "CLM-1001/decision", {
    outcome: "refer",
    payout: 0,
    reason: "The carrier's notice is missing. We need it to decide.",
    policy_section: "3. Trip Delay",
  });
  await expect(page.getByText("Referred")).toBeVisible();
  await expect(
    page.getByText("The carrier's notice is missing."),
  ).toBeVisible();
});

test("a payout over $1,000 waits for a handler's sign-off", async ({
  page,
  request,
}) => {
  await send(request, "CLM-1003/start", { thread_id: "e2e" });
  await send(request, "CLM-1003/decision", {
    outcome: "approve",
    payout: 1500,
    reason: "The treatment is covered. The bill supports it.",
    policy_section: "7. Emergency Medical",
  });
  const payment = await request.post("/api/claims/CLM-1003/payment", {
    data: { amount: 1500 },
  });
  expect(payment.status()).toBe(409);

  await page.goto("/#/claims/CLM-1003");
  await page.getByLabel("Handler").selectOption("Dana Whitfield");
  await page
    .getByRole("button", { name: "Sign off and pay $1,500.00" })
    .click();
  await expect(page.getByText(/^\$1,500.00 paid on/)).toBeVisible();
  await expect(page.getByText(/^Dana Whitfield, /)).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
});

test("a handler reads the agent's instructions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Agent instructions" }).click();
  await expect(
    page.getByText("You decide travel insurance claims"),
  ).toBeVisible();
});

test("a handler's choice of dark mode lasts after a reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const toggle = page.getByLabel("Dark mode");
  const root = page.locator("html");
  await expect(toggle).not.toBeChecked();
  await expect(root).toHaveCSS("background-color", "rgb(240, 244, 245)");
  await toggle.check();
  await expect(root).toHaveCSS("background-color", "rgb(4, 35, 46)");
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(root).toHaveCSS("background-color", "rgb(4, 35, 46)");
});
