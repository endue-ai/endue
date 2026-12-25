import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const id = (n: number) => `ag_01JBZ8Q4MR00000000000000${String(n).padStart(2, "0")}`;

test.beforeEach(async ({ page }) => {
  await openShell(page);
});

async function switchMode(page: Page, mode: string) {
  await page.click(".mode-chip.is-current");
  await page.click(`.mode-menu [data-mode="${mode}"]`);
  await page.mouse.move(720, 600);
  await step(page, 400);
}

/** A colour token as the engine computes it. */
const colourOf = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, token);

/** The ring around an agent's avatar: its computed box shadow, "none" without one. */
const ringOf = (page: Page, agent: string) =>
  page
    .locator(`.sidebar [data-agent="${agent}"]`)
    .evaluate((avatar) => getComputedStyle(avatar).boxShadow);

/**
 * The mark at the agent bar's inner left edge beside a control (its `::before`), null without one:
 * its size, colour, corners, how far it is from the bar's left, how far its middle is below the
 * control's, and the room left between it and the control's ring.
 */
const markOf = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(`.sidebar ${sel}`);
    const bar = document.querySelector<HTMLElement>(".sidebar");
    if (!el || !bar) throw new Error(`no ${sel}`);
    const before = getComputedStyle(el, "::before");
    if (before.content === "none") return null;
    const at = el.getBoundingClientRect();
    const left = at.left + Number.parseFloat(before.left);
    const top = at.top + Number.parseFloat(before.top);
    // The ring is the box shadow's widest spread (chrome.css), none at rest.
    const spreads = [...getComputedStyle(el).boxShadow.matchAll(/(-?[\d.]+)px(?=,|$)/g)];
    const ring = Math.max(0, ...spreads.map((m) => Number.parseFloat(m[1] ?? "0")));
    return {
      size: [before.width, before.height],
      colour: before.backgroundColor,
      fromBar: left - bar.getBoundingClientRect().left,
      corners: before.borderRadius,
      belowMiddle: top + Number.parseFloat(before.height) / 2 - (at.top + at.height / 2),
      clearOfRing: at.left - ring - (left + Number.parseFloat(before.width)),
    };
  }, selector);

/** Top-left corners of the system layer's parts. */
const corners = (page: Page) =>
  page.evaluate(() =>
    [".modes", ".mode-chip.is-current", ".desktops", ".sidebar"].map((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return [sel, Math.round(r?.x ?? -1), Math.round(r?.y ?? -1)];
    }),
  );

test.describe("the system layer", () => {
  test("holds the mode switcher, desktops and agent bar, at the same place in every mode", async ({
    page,
  }) => {
    const system = page.locator('[data-layer="system"]');
    await expect(system.locator(".modes")).toBeVisible();
    await expect(system.locator(".desktops")).toBeVisible();
    await expect(system.locator(".sidebar")).toBeVisible();
    const before = await corners(page);
    for (const mode of ["deep-work", "review", "studio", "night", "morning"]) {
      await switchMode(page, mode);
      await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", mode);
      expect(await corners(page)).toEqual(before);
    }
  });

  test("a mode changes the layer below it, never the system layer: Night hides the rail", async ({
    page,
  }) => {
    await switchMode(page, "night");
    await expect(page.locator(".rail")).toBeHidden();
    await expect(page.locator(".drawer")).toBeVisible();
    await expect(page.locator(".sidebar")).toBeVisible();
    await expect(page.locator(".modes")).toBeVisible();
    await switchMode(page, "morning");
    await expect(page.locator(".rail")).toBeVisible();
  });

  test("sits above everything a mode lays out: Eris dragged onto the agent bar goes under it", async ({
    page,
  }) => {
    const bar = await page.locator(".sidebar").boundingBox();
    if (!bar) throw new Error("no agent bar");
    await page.evaluate((y) => {
      const { desk } = window.__shell;
      desk.store.set((s) => ({
        session: {
          ...s.session,
          1: {
            surfaces: [],
            eris: { x: 0, y },
            rail: { visible: true },
            drawer: { visible: true },
          },
        },
      }));
    }, Math.round(bar.y));
    await step(page, 16);
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest(".sidebar, .eris")?.className ?? "",
      [bar.x + bar.width / 2, bar.y + 40] as const,
    );
    expect(hit).toContain("sidebar");
  });
});

test.describe("the agent bar reads the agent directory", () => {
  test("lists the space's agents with their A2A presence", async ({ page }) => {
    const avatars = page.locator(".sidebar [data-agent]");
    await expect(avatars).toHaveCount(3);
    await expect(avatars.nth(0)).toHaveAttribute("data-agent", id(1));
    await expect(page.locator(`[data-agent="${id(1)}"]`)).toHaveAttribute(
      "data-presence",
      "working",
    );
    await expect(page.locator(`[data-agent="${id(1)}"]`)).toHaveAttribute(
      "aria-label",
      "Mira · 일하는 중",
    );
    await expect(page.locator(`[data-agent="${id(2)}"]`)).toHaveAttribute("data-presence", "idle");
    await expect(page.locator(`[data-agent="${id(3)}"]`)).toHaveAttribute(
      "data-presence",
      "waiting",
    );
    await expect(page.locator(`[data-agent="${id(3)}"]`)).toHaveAttribute(
      "aria-label",
      "Juno · 대기 중",
    );
    // The state is a ring of the avatar's own (#292): info while it works, warning while it
    // waits, none at rest; nothing is laid over the avatar.
    const card = await colourOf(page, "--desk-card");
    expect(await ringOf(page, id(1))).toBe(
      `${card} 0px 0px 0px 2px, ${await colourOf(page, "--desk-info")} 0px 0px 0px 3.5px`,
    );
    expect(await ringOf(page, id(3))).toBe(
      `${card} 0px 0px 0px 2px, ${await colourOf(page, "--desk-warning")} 0px 0px 0px 3.5px`,
    );
    expect(await ringOf(page, id(2))).toBe("none");
    await expect(page.locator(".avatar-dot")).toHaveCount(0);
    // The selected one has a 3 by 18 bar in the primary colour at the bar's inner left edge.
    const mark = (selector: string) => markOf(page, selector);
    const selected = {
      size: ["3px", "18px"],
      colour: await colourOf(page, "--desk-primary"),
      // Inside the bar's 1px border.
      fromBar: 1,
    };
    const bare = (m: Awaited<ReturnType<typeof markOf>>) =>
      m && { size: m.size, colour: m.colour, fromBar: m.fromBar };
    expect(bare(await mark(`[data-agent="${id(1)}"]`))).toEqual(selected);
    expect(bare(await mark('[data-space="sp_home"]'))).toEqual(selected);
    expect(await mark(`[data-agent="${id(2)}"]`)).toBeNull();
    expect(await mark('[data-space="sp_studio"]')).toBeNull();
    await page.click('[data-space="sp_studio"]');
    await expect(avatars).toHaveCount(2);
    await expect(page.locator(`[data-agent="${id(4)}"]`)).toHaveAttribute(
      "data-presence",
      "working",
    );
    await expect(page.locator(`[data-agent="${id(5)}"]`)).toHaveAttribute("data-presence", "idle");
  });

  test("an agent called up on the desk has a white dot at the bar's edge, and the selected one keeps its bar", async ({
    page,
  }, info) => {
    // Mira is selected and works, Theo rests, Juno waits; none is on the desk yet.
    for (const n of [1, 2, 3])
      expect((await markOf(page, `[data-agent="${id(n)}"]`))?.size ?? null).toEqual(
        n === 1 ? ["3px", "18px"] : null,
      );
    await page.evaluate(
      (views) => window.__shell.desk.store.set({ floats: views.map((view) => ({ view })) }),
      [1, 2, 3].map((n) => `agent:${id(n)}`),
    );
    const primary = await colourOf(page, "--desk-primary");
    // A 4 by 4 dot in the primary colour (white in the dark scheme), level with the avatar's
    // middle, inside the bar's 1px border and clear of a ring.
    for (const n of [2, 3]) {
      const dot = await markOf(page, `[data-agent="${id(n)}"]`);
      if (!dot) throw new Error(`no dot beside agent ${n}`);
      const { corners, clearOfRing, ...rest } = dot;
      expect(rest, `agent ${n}`).toEqual({
        size: ["4px", "4px"],
        colour: primary,
        fromBar: 1,
        belowMiddle: 0,
      });
      // Round: its corners are at least half its side.
      expect(Number.parseFloat(corners), `agent ${n}`).toBeGreaterThanOrEqual(2);
      expect(clearOfRing, `agent ${n}`).toBeGreaterThanOrEqual(0);
    }
    // Selected and on the desk, Mira keeps the selected one's bar.
    expect((await markOf(page, `[data-agent="${id(1)}"]`))?.size).toEqual(["3px", "18px"]);
    await expect(page.locator(`.sidebar [data-agent="${id(2)}"]`)).toHaveAttribute(
      "aria-description",
      "데스크에 띄움",
    );
    // The bar as the PR shows it, in the dark scheme and the light.
    await page.mouse.move(720, 780);
    for (const scheme of ["dark", "light"]) {
      await page.evaluate(
        (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
        scheme,
      );
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      const shot = info.outputPath(`agent-bar-on-desk-${scheme}.png`);
      await page.locator("#desk .sidebar").screenshot({ path: shot });
      await info.attach(`The agent bar with agents on the desk (${scheme})`, {
        path: shot,
        contentType: "image/png",
      });
    }
    // Put away, the dots go.
    await page.evaluate(() => window.__shell.desk.store.set({ floats: [] }));
    expect(await markOf(page, `[data-agent="${id(2)}"]`)).toBeNull();
    expect(await markOf(page, `[data-agent="${id(3)}"]`)).toBeNull();
  });

  test("follows the directory: a new working A2A task lights the agent's ring", async ({
    page,
  }) => {
    await expect(page.locator(`[data-agent="${id(2)}"]`)).toHaveAttribute("data-presence", "idle");
    expect(await ringOf(page, id(2))).toBe("none");
    await page.evaluate(async () => {
      const { desk, bridge } = window.__shell;
      const task = bridge.fake.directory.tasks.find((t) => t.goal === "Tidy meeting notes");
      if (task) task.status = "working";
      await desk.refresh();
    });
    await expect(page.locator(`[data-agent="${id(2)}"]`)).toHaveAttribute(
      "data-presence",
      "working",
    );
    expect(await ringOf(page, id(2))).toContain(await colourOf(page, "--desk-info"));
    await expect(page.locator(".run-chip")).toHaveCount(3);
  });

  test("past six agents, the last place opens the rest", async ({ page }) => {
    await page.evaluate(async () => {
      const { desk, bridge } = window.__shell;
      const [first] = bridge.fake.directory.agents;
      if (!first) return;
      for (const [n, name] of ["Ada", "Bo", "Cy", "Dee", "Eve"].entries()) {
        const createdAt = "2026-09-01T09:00:00.000Z";
        const agent = {
          ...first.agent,
          id: `ag_extra_${n}`,
          name,
          slug: name.toLowerCase(),
          createdAt,
        };
        bridge.fake.directory.agents.push({ agent, spaceId: "sp_home" });
      }
      await desk.refresh();
    });
    await expect(page.locator(".sidebar [data-agent]")).toHaveCount(5);
    const more = page.locator(".avatar-more");
    // Folded, it shows only the count (#1017), and the count is in its name (WCAG 2.5.3): "+3" in
    // "에이전트 3개 더", which is also its tooltip.
    await expect(more).toHaveText("+3");
    await expect(more).toHaveAttribute("aria-label", "에이전트 3개 더");
    await more.click();
    const list = page.getByRole("dialog", { name: "에이전트 3개 더" });
    const named = await list
      .locator("[data-agent]")
      .evaluateAll((items) => items.map((i) => i.getAttribute("data-agent")));
    expect(named).toEqual(["ag_extra_2", "ag_extra_3", "ag_extra_4"]);
    await list.locator('[data-agent="ag_extra_4"]').click();
    await expect(page.locator('[data-surface="agent:ag_extra_4"]')).toBeVisible();
  });

  test("a bar taller than its place scrolls, and draws no scrollbar", async ({ page }) => {
    // The shortest app: the bar's place is shorter than the bar.
    await page.setViewportSize({ width: 1100, height: 520 });
    const bar = page.locator(".sidebar");
    const seen = await bar.evaluate((el) => {
      const style = getComputedStyle(el);
      const borders =
        Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
      return {
        fits: el.scrollHeight <= el.clientHeight,
        scrollbar: style.scrollbarWidth,
        gutter: (el as HTMLElement).offsetWidth - el.clientWidth - borders,
      };
    });
    expect(seen.fits).toBe(false);
    expect(seen.scrollbar).toBe("none");
    expect(seen.gutter).toBe(0);
    await bar.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await bar.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  });

  test("an agent's screen shows its A2A card and the tasks it is doing", async ({ page }) => {
    await page.click(`.sidebar [data-agent="${id(1)}"]`);
    const screen = page.locator(`[data-surface="agent:${id(1)}"]`);
    await expect(screen).toBeVisible();
    await expect(screen.locator(".surface-name")).toHaveText("Mira의 화면");
    await expect(screen.locator(".agent-desc")).toHaveText(
      "Keeps the inbox and the calendar in order.",
    );
    await expect(screen.locator(".skill > span:first-child")).toHaveText([
      "Sort the inbox",
      "Plan the day",
    ]);
    await expect(screen.locator(".agent-caps .tag")).toHaveText(["동시에 2개", "스트리밍"]);
    await expect(screen.locator(".task-list .pop-row")).toHaveText(["Sort the inbox진행 중 · 62%"]);
  });

  test("says so when the directory cannot be read", async ({ page }) => {
    await page.evaluate(async () => {
      const { desk, bridge } = window.__shell;
      bridge.spaces.list = () => Promise.reject(new Error("offline"));
      await desk.refresh();
    });
    await expect(page.getByRole("img", { name: "에이전트 목록을 읽지 못했습니다" })).toBeVisible();
    await expect(page.locator(".sidebar [data-agent]")).toHaveCount(3);
  });
});
