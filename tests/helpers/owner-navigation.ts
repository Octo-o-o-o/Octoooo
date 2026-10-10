import type { Page } from "playwright";

/** Use the visible Owner page search, including the first-run onboarding shell. */
export async function openOwnerPage(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: "搜索页面", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "搜索页面", exact: true });
  await dialog.getByLabel("页面名称", { exact: true }).fill(label);
  await dialog.getByRole("button", { name: label, exact: true }).click();
}
