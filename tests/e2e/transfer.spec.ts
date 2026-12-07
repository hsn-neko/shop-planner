// Export and import: a round trip through a real downloaded file, and a hostile file that must be refused or cleaned.
import { expect, test, type Page } from "@playwright/test";

const XSS = '"><img src=x onerror="window.__pwned=1">';

async function openLayouts(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator("#stCount")).toHaveText(/seats$/);
  const t = page.locator('[data-tab="layouts"]');
  if ((await t.getAttribute("aria-selected")) !== "true") await t.click();
}

test("export a layout to a file and import it back as a copy", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openLayouts(page);
  const before = await page.locator("#slots [data-slot]").count();

  await page.locator("#bExport").click();
  await expect(page.locator("#xfer")).toBeVisible();
  await expect(page.locator("[data-xk]:checked")).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#xSave").click()]);
  expect(download.suggestedFilename()).toMatch(/^shop-planner-.+-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  await page.locator("#xferClose").click();

  await page.locator("#bImport").click();
  await page.locator("#xFile").setInputFiles(path);
  await expect(page.locator("#xCheck")).toContainText("1 layout to add");
  await expect(page.locator("#xCheck")).toContainText("(imported)");
  await page.locator("#xGo").click();
  await expect(page.locator("#xfer")).toBeHidden();
  await expect(page.locator("#slots [data-slot]")).toHaveCount(before + 1);
  await expect(page.locator("#slots [aria-pressed=true]")).toContainText("(imported)");
  await expect(page.locator("#stClash")).toHaveText("No clashes");
  expect(errors).toEqual([]);
});

test("a file that isn't ours is refused, and nothing is added", async ({ page }) => {
  await openLayouts(page);
  const before = await page.locator("#slots [data-slot]").count();
  await page.locator("#bImport").click();
  await page.locator("#xFile").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":"world"}') });
  await expect(page.locator("#xCheck")).toContainText("isn't a Shop Planner layout file");
  await expect(page.locator("#xGoRow")).toBeHidden();
  await page.locator("#xferClose").click();
  await expect(page.locator("#slots [data-slot]")).toHaveCount(before);
});

test("script in an imported file never runs", async ({ page }) => {
  await openLayouts(page);
  const file = {
    app: "shop-planner", format: 1, exported: XSS,
    layouts: [{ layout: { label: XSS, room: { w: 8, d: 10, h: 3, door: 0 }, palette: XSS, warmth: 0.5, items: [{ type: XSS, x: 0, z: 0, r: 0 }, { type: "plant", x: 0, z: 0, r: 0, color: XSS }], areas: [{ id: XSS, name: XSS, kind: "cafe", finish: "rug", x0: -1, x1: 1, z0: 1, z1: 3 }] }, versions: [{ id: XSS, name: XSS, time: 1, count: 0, seats: 0, data: "{}" }] }],
    custom: [{ type: XSS, name: XSS, shape: "block", w: 1, d: 1, h: 1, seats: 0 }],
    roomNames: [XSS],
  };
  await page.locator("#bImport").click();
  await page.locator("#xFile").setInputFiles({ name: "evil.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.locator("#xCheck")).toContainText("1 layout to add");
  await page.locator("#xGo").click();
  await expect(page.locator("#xfer")).toBeHidden();
  // look everywhere the names show up: layouts list, inventory, room editor
  await page.locator("#bExport").click();
  await page.locator("#xferClose").click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator("img[src=x]").count()).toBe(0);
});
