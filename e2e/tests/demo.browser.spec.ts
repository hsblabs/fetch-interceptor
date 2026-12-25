import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
	await page.goto("/demo");
	await page.getByRole("slider").fill("100");
});

test("logs both transports and reveals their messages", async ({ page }) => {
	await page.getByRole("button", { exact: true, name: "fetch" }).click();
	await expect(page.locator("li")).toHaveCount(1);
	await page.getByRole("button", { exact: true, name: "XHR" }).click();
	await expect(page.locator("li")).toHaveCount(2);
	await expect(page.locator("li").first()).toContainText("XHR");

	await page.locator("summary").first().click();
	await expect(page.locator("li").first().locator("pre")).toHaveCount(2);
	await expect(page.locator("li pre").first()).toBeVisible();
});

test("leaves traffic unlogged while the tap is open", async ({ page }) => {
	await page.getByRole("checkbox").uncheck();
	const response = page.waitForResponse(/\/api\/demo/);
	await page.getByRole("button", { exact: true, name: "fetch" }).click();
	await response;
	await expect(page.locator(".packet")).toHaveCount(0);
	await expect(page.locator("li")).toHaveCount(0);
});

for (const transport of ["fetch", "XHR"]) {
	test(`aborts ${transport} requests in flight`, async ({ page }) => {
		await page.getByRole("slider").fill("3000");
		await page.getByRole("button", { exact: true, name: transport }).click();
		await page.locator(".packet").dispatchEvent("click");
		await expect(page.locator("li.broken")).toContainText("abort");

		await page.getByRole("button", { exact: true, name: transport }).click();
		await page.keyboard.press("Escape");
		await expect(page.locator("li.broken")).toHaveCount(2);
		await expect(page.locator(".packet")).toHaveCount(0);
	});
}
