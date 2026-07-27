import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { argosScreenshot } from "@argos-ci/playwright";
import { type Page, test } from "@playwright/test";

type StoryEntry = { id: string; title: string; name: string; type: string };
type StoryIndex = { entries: Record<string, StoryEntry> };

// A mode is a set of Storybook globals, exactly like the entries modes.ts
// builds for Chromatic: { light: { mode: "light" }, "jumper dark": { theme, mode } }.
type Modes = Record<string, Record<string, string>>;
type ChromaticParams = { disableSnapshot?: boolean; modes?: Modes };

declare global {
	interface Window {
		__STORYBOOK_PREVIEW__?: {
			storyRenders?: {
				id: string;
				phase?: string;
				story?: { parameters?: { chromatic?: ChromaticParams } };
			}[];
		};
	}
}

const indexPath = fileURLToPath(
	new URL("../storybook-static/index.json", import.meta.url),
);
const index: StoryIndex = JSON.parse(readFileSync(indexPath, "utf-8"));

const only = process.env.ARGOS_ONLY?.split(",").map((s) => s.trim());

const stories = Object.values(index.entries).filter(
	(entry) => entry.type === "story" && (!only || only.includes(entry.id)),
);

// Storybook 10 dropped `currentRender` for a `storyRenders` array, so every
// lookup goes through the story id rather than through a "current" pointer.
async function openStory(
	page: Page,
	id: string,
	globals?: Record<string, string>,
) {
	const query = globals
		? `&globals=${Object.entries(globals)
				.map(([key, value]) => `${key}:${value}`)
				.join(";")}`
		: "";
	await page.goto(`/iframe.html?id=${id}&viewMode=story${query}`);
	await page.waitForFunction(
		(storyId) =>
			window.__STORYBOOK_PREVIEW__?.storyRenders?.some(
				(render) =>
					render.id === storyId &&
					(render.phase === "completed" || render.phase === "finished"),
			) === true,
		id,
	);
}

function readChromatic(page: Page, id: string): Promise<ChromaticParams> {
	return page.evaluate(
		(storyId) =>
			window.__STORYBOOK_PREVIEW__?.storyRenders?.find(
				(render) => render.id === storyId,
			)?.story?.parameters?.chromatic ?? {},
		id,
	);
}

for (const story of stories) {
	test(`${story.title} › ${story.name}`, async ({ page }) => {
		await openStory(page, story.id);

		// The preview turns snapshots off for every story and each story opts back
		// in with a parameter from .storybook/modes.ts, so the harness captures
		// exactly the set the repo already reviews.
		const chromatic = await readChromatic(page, story.id);
		test.skip(
			chromatic.disableSnapshot !== false,
			"story does not opt in to snapshots",
		);

		// Spinners, skeletons and progress bars legitimately keep aria-busy set.
		const isLoadingState = /load(ing|er)|skeleton|spinner|progress/i.test(
			`${story.title} ${story.name}`,
		);
		const entries = Object.entries(chromatic.modes ?? { default: {} });

		for (const [modeName, globals] of entries) {
			if (Object.keys(globals).length > 0) {
				await openStory(page, story.id, globals);
			}
			// Scrollable regions can settle on a non-deterministic offset.
			await page.evaluate(() => {
				for (const el of Array.from(document.querySelectorAll("*"))) {
					if (el.scrollLeft !== 0) el.scrollLeft = 0;
					if (el.scrollTop !== 0) el.scrollTop = 0;
				}
			});
			await argosScreenshot(page, `${story.id} ${modeName}`, {
				stabilize: isLoadingState ? { waitForAriaBusy: false } : true,
			});
		}
	});
}
