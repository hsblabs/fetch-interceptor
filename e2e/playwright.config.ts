import { defineConfig } from "@playwright/test";

// Not the port of `pnpm demo`. Set PORT to run several checkouts at once.
const port = Number(process.env.PORT ?? "4174");

export default defineConfig({
	testDir: "./tests",
	testMatch: ["**/*.browser.spec.ts"],
	reporter: "line",
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		headless: true,
		// For machines that ship a browser but cannot download Playwright's own.
		launchOptions: { executablePath: process.env.CHROMIUM_PATH },
	},
	webServer: {
		command: "pnpm run serve",
		env: { PORT: String(port) },
		port,
		// Never test a server that another checkout or an old run left behind.
		reuseExistingServer: false,
		timeout: 30_000,
	},
});
