import { expect, test } from "@playwright/test";

test("offers passkey sign-in and registration", async ({ page }) => {
  await page.goto("/identity/login");
  await expect(
    page.getByRole("button", { name: "Log in with passkey" }),
  ).toBeEnabled();
  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(
    page.getByRole("button", { name: "Sign up with passkey" }),
  ).toBeEnabled();
});
