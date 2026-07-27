import { defineConfig } from "@playwright/test";

// The Storybook build is served from the repo root, so the harness never needs
// the dev server and every run reads the same static bundle CI publishes.
const PORT = Number(process.env.ARGOS_PORT ?? 6113);

export default defineConfig({
	testDir: ".",
	testMatch: "stories.spec.ts",
	timeout: 90_000,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 4 : 6,
	fullyParallel: true,
	reporter: process.env.CI
		? [["list"], ["@argos-ci/playwright/reporter"]]
		: "list",
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		contextOptions: { reducedMotion: "reduce" },
	},
	webServer: {
		command: `npx --yes http-server ../storybook-static --port ${PORT} --silent -c-1`,
		url: `http://127.0.0.1:${PORT}/iframe.html`,
		reuseExistingServer: true,
		timeout: 60_000,
	},
});
