import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// The side of an agent's window as endue.ai's sidebar (ADR 0411, FT-07, ADR 0741): the Routines and
// Outputs tiles, each showing its list in the thread's place, a routine paused, run now and deleted
// there and the files the agent made listed (ADR 0753); the Chat, Channels and Resources tabs;
// on Chat the agent's topics, one unfolding to its threads, a thread opening in the thread, a topic
// named in place, and a row pinned from its menu; on Channels what came in from outside. The side
// holds at 200 px, in dark and light with high contrast.
test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
/** Where the PR's frames go, when asked: `SIDE_SHOTS=<dir>`. */
const SHOTS = process.env.SIDE_SHOTS;

async function shot(view: Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const frame = view.locator("xpath=ancestor::section[contains(@class,'surface')]");
  await frame.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function openMiso(page: Page, query = "?lang=en&endue=signed-in"): Promise<Locator> {
  await openShell(page, query);
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  return view;
}

const theme = (page: Page, mode: string) =>
  page.evaluate((m) => window.__shell.desk.runtime.commands.run(`desk.theme.${m}`), mode);

test("the side's tabs, a topic's threads, and the routines and outputs lists", async ({ page }) => {
  const view = await openMiso(page);
  const side = view.locator(".thread-side");
  await expect(side.locator("[data-side-tab]")).toHaveText(["Chat", "Channels", "Resources"]);
  await expect(side.locator("[data-side-tab=chat]")).toHaveAttribute("aria-selected", "true");
  await expect(side.locator("[data-section=running] .thread-side-title")).toHaveText([
    "Move Friday's dentist",
  ]);
  await expect(side.locator("[data-section=pinned] .thread-side-title")).toHaveText([
    "Trip to Lisbon",
  ]);
  await expect(side.locator(".thread-topic .thread-side-title")).toHaveText([
    "# launch-plan",
    "# weekly-review",
  ]);
  // A topic unfolds to its threads and "New thread"; a thread opens in the thread.
  await side.locator("[data-key=topic-tp_launch]").click();
  const threads = side.locator("[data-topic=tp_launch] .thread-topic-threads");
  await expect(threads.locator("[data-conversation] .thread-side-title")).toHaveText([
    "Pricing page copy",
    "Launch checklist",
  ]);
  await expect(threads.locator("[data-action=new-thread]")).toHaveText("New thread");
  await threads.locator("[data-conversation=cnv_topic1]").click();
  await expect(view.locator(".thread-bubble").first()).toHaveText("Pricing page copy");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `1-chat-topic-unfolded-${scheme}`);
  }

  // The tiles: their counts, each showing its list in the thread's place.
  await expect(side.locator("[data-panel] .thread-side-title")).toHaveText(["Routines", "Outputs"]);
  await expect(side.locator("[data-count=routines]")).toHaveText("2");
  await expect(side.locator("[data-count=outputs]")).toHaveText("4");
  await side.locator("[data-panel=routines]").click();
  const panel = view.locator(".thread-panel");
  await expect(view.locator(".thread-home")).toBeHidden();
  await expect(panel.locator("[data-starts]")).toHaveText([
    "Every weekday at 9:00",
    "When its webhook is called",
    "Every Monday at 8:00",
  ]);
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `2-tile-routines-${scheme}`);
  }
  await side.locator("[data-panel=outputs]").click();
  // The files the agent made, as the inspector lists them (ADR 0753).
  await expect(panel.locator("[data-list=files] [data-output]")).toHaveCount(4);
  await shot(view, "3-tile-outputs-light");
  await panel.locator("[data-action=panel-back]").click();
  await expect(view.locator(".thread-home")).toBeVisible();
});

test("a routine paused, run now and deleted from the side (ADR 0753)", async ({ page }) => {
  const view = await openMiso(page);
  const side = view.locator(".thread-side");
  await side.locator("[data-panel=routines]").click();
  const panel = view.locator(".thread-panel");
  const brief = panel.locator("[data-routine=rt_brief]");
  await expect(panel.locator("[data-summary]")).toHaveText("2 on · 1 paused");
  await brief.locator("[data-switch]").click();
  await expect(brief.locator("[data-switch]")).not.toBeChecked();
  await expect(side.locator("[data-count=routines]")).toHaveText("1");
  await brief.locator("[data-action=routine-run]").click();
  await expect(brief.locator("[data-note]")).toHaveText("Started");
  await brief.locator("[data-action=routine-run]").click();
  await expect(brief.locator("[data-note]")).toHaveText(
    "The previous run is still going. Try again when it finishes.",
  );
  const digest = panel.locator("[data-routine=rt_digest]");
  await digest.locator("[data-action=routine-delete]").click();
  await expect(digest.locator("[data-asking]")).toContainText("Delete “Weekly digest”?");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `4-routine-changes-${scheme}`);
  }
  await digest.locator("[data-action=routine-delete-yes]").click();
  await expect(panel.locator("[data-routine]")).toHaveCount(2);
});

test("a topic named in place, a row pinned from its menu, and the Channels tab", async ({
  page,
}) => {
  const view = await openMiso(page);
  const side = view.locator(".thread-side");
  await side.locator("[data-action=add-topic]").click();
  const name = side.getByRole("textbox", { name: "Topic name" });
  await expect(name).toBeFocused();
  await name.fill("Launch week");
  await name.press("Enter");
  await expect(side.locator(".thread-topic .thread-side-title").first()).toHaveText(
    "# Launch week",
  );
  await expect(side.locator("[data-form=topic]")).toHaveCount(0);

  const row = side.locator("[data-section=recent] [data-conversation=cnv_sample4]");
  await row.hover();
  await side.locator("[data-section=recent] [data-key=recent-row-menu-cnv_sample4]").click();
  const menu = side.locator(".thread-row-menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Pin", "Archive"]);
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `6-row-menu-${scheme}`);
  }
  await menu.getByRole("menuitem", { name: "Pin" }).click();
  await expect(side.locator("[data-section=pinned] .thread-side-title")).toHaveText([
    "Sort this week's mail",
    "Trip to Lisbon",
  ]);

  await side.locator("[data-side-tab=channels]").click();
  await expect(side.locator("[data-section=channel-slack] .thread-side-title")).toHaveText([
    "#sales",
  ]);
  await expect(side.locator("[data-section=live] .thread-side-title")).toHaveText([
    "Visitor from Lisbon",
  ]);
  await expect(side.locator("[data-section=mcp] .thread-side-title")).toHaveText([
    "From an editor",
  ]);
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `7-channels-${scheme}`);
  }
  await side.locator("[data-side-tab=resources]").click();
  await expect(side.locator("[data-action=open-studio-resources]")).toBeVisible();
  await shot(view, "8-resources-light");
});

test("the side holds at 200 px, in dark and light with high contrast", async ({ page }) => {
  const settings = encodeURIComponent(JSON.stringify({ "desk.theme.contrast": "high" }));
  const view = await openMiso(page, `?lang=en&endue=signed-in&init=${settings}`);
  const id = await view.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!id) throw new Error("The agent window is unavailable.");
  await page.evaluate((w) => window.__shell.wm.place(w, { x: 700, y: 200, w: 236, h: 580 }), id);
  await step(page, 600);
  await view.getByRole("button", { name: "Show conversations" }).click();
  const side = view.locator(".thread-side");
  await expect(side).toBeVisible();
  await side.locator("[data-key=topic-tp_launch]").click();
  await expect(side.locator("[data-action=new-thread]")).toBeVisible();
  const fits = () =>
    side.evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return {
        width: el.getBoundingClientRect().width,
        over: el.scrollWidth - el.clientWidth,
        // What sticks out, to name it when the side does not hold.
        wide: [...el.querySelectorAll<HTMLElement>("*")]
          .filter((c) => c.getBoundingClientRect().right > right + 0.5)
          .map((c) => c.className || c.tagName)
          .slice(0, 5)
          .join(", "),
      };
    });
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    const box = await fits();
    expect(box.width).toBeGreaterThanOrEqual(199);
    expect(box.over, box.wide).toBeLessThanOrEqual(0);
    // Its three tabs' words are whole, and none runs into the next.
    const cut = await side
      .locator(".thread-side-tab-label")
      .evaluateAll((all) =>
        all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
      );
    expect(cut).toEqual([]);
    await shot(view, `4-side-200-chat-${scheme}`);
  }
  await expect(side.locator("[data-count=routines]")).toHaveText("2");
  await side.locator("[data-side-tab=channels]").click();
  await expect(side.locator("[data-section=live]")).toBeVisible();
  const channels = await fits();
  expect(channels.over, channels.wide).toBeLessThanOrEqual(0);
  await shot(view, "5-side-200-channels-light");
});
