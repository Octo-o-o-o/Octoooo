import type { Page } from "playwright";

/** Optional review images; DOM and behavior assertions run regardless. */
export async function captureScreenshot(page: Page, options: Parameters<Page["screenshot"]>[0]): Promise<void> {
  if (process.env.ANYVIA_TEST_SCREENSHOTS === "1") await page.screenshot(options);
}
