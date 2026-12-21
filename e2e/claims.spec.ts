import { expect, test } from "@playwright/test";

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
