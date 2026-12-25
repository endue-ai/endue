import { expect, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openApps, openShell, step } from "./shell-helpers";

// An agent at work points at the windows where its work lands (JN-06, ADR 0766): besides its own
// screen, a terminal whose folder is inside its run's folder. Its link runs from its face to each
// window's border and nothing of it is drawn inside the window it points at (ADR 0760). The fixture's
// terminal is the counter's page under the terminal's id (shell.html?apps=1); what the terminal
// app says of its folders is put in its command here.
test.use({ viewport: DESK });

const TERMINAL = "endue.terminal";
const claude = (page: Page) => page.locator('.agent-float[data-view="local:claude"]');
/** For a person to see it: ERIS_SHOTS=<dir> keeps a picture. */
const shot = async (page: Page, name: string) => {
  const dir = process.env.ERIS_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

/** Claude Code's run, working in `cwd` (or ended). */
const runIn = (page: Page, cwd: string, state = "running") =>
  page.evaluate(
    ([cwd, state]) =>
      window.__shell.desk.store.set((s) => ({
        localRuns: [
          {
            runId: "e2e-run",
            agent: "claude",
            caller: "desk",
            prompt: "Fix the tests",
            cwd,
            access: "read-only",
            state: state as "running",
            startedAt: new Date().toISOString(),
            text: "",
            tools: 0,
          },
          ...s.localRuns.filter((r) => r.runId !== "e2e-run"),
        ],
      })),
    [cwd, state] as const,
  );

/**
 * Each link: the window whose border its ring lies on, and whether any point of its line lies more
 * than 4.5 px (the ring's radius and the line's width) inside that window.
 */
const links = (page: Page) =>
  page.evaluate(() => {
    const windows = [...document.querySelectorAll<HTMLElement>(".surface[data-surface]")]
      .map((el) => ({ id: el.dataset.surface ?? "", r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const near = (a: number, b: number) => Math.abs(a - b) <= 1.5;
    const onBorder = (r: DOMRect, x: number, y: number) =>
      ((near(x, r.left) || near(x, r.right)) && y >= r.top - 1.5 && y <= r.bottom + 1.5) ||
      ((near(y, r.top) || near(y, r.bottom)) && x >= r.left - 1.5 && x <= r.right + 1.5);
    const inside = (r: DOMRect, x: number, y: number) =>
      x > r.left + 4.5 && x < r.right - 4.5 && y > r.top + 4.5 && y < r.bottom - 4.5;
    return [...document.querySelectorAll<SVGSVGElement>(".talk-link")].map((svg) => {
      const box = svg.getBoundingClientRect();
      const ring = svg.querySelector<SVGCircleElement>(".talk-link-ring");
      const [x, y] = [
        box.left + (ring?.cx.baseVal.value ?? 0),
        box.top + (ring?.cy.baseVal.value ?? 0),
      ];
      const target = windows.find((w) => onBorder(w.r, x, y));
      const line = svg.querySelector<SVGPathElement>(".talk-link-line");
      const length = line?.getTotalLength() ?? 0;
      let over = false;
      for (let d = 0; d <= length; d += 2) {
        const p = line?.getPointAtLength(d);
        if (p && target && inside(target.r, box.left + p.x, box.top + p.y)) over = true;
      }
      return { to: target?.id ?? null, over };
    });
  });

test("an agent at work links to a terminal on its folder, and never draws inside it", async ({
  page,
}) => {
  await openShell(page, "?apps=1&lang=en&local-agents=1");
  await openApps(page, TERMINAL);
  await expect(page.locator(`section.surface[data-surface="${TERMINAL}"]`)).toBeVisible();
  // Off the bar, so the agent's profile beside its row floats over open desk.
  await page.evaluate(
    (id) => window.__shell.wm.place(id, { x: 700, y: 470, w: 560, h: 300 }),
    TERMINAL,
  );
  // What the terminal app says of its terminals: one in the repository, one elsewhere.
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.define("endue.terminal.sessions", {
      title: "List the terminals",
      owner: "desk",
      run: async () => [
        { session: "1", cwd: "/work/desk/packages" },
        { session: "2", cwd: "/home" },
      ],
    }),
  );
  await openAgentWindow(page, '.sidebar [data-local-agent="claude"]');
  await expect(claude(page)).toBeVisible();
  await expect(page.locator(".talk-link")).toHaveCount(0);

  // At work in another folder: it links to its own screen only.
  await runIn(page, "/work/other");
  await step(page, 700);
  await expect(page.locator(".talk-link")).toHaveCount(1);
  expect(await page.evaluate(() => window.__shell.desk.store.get().windowFolders)).toEqual([
    { window: "endue.terminal", kind: "shell", folder: "/work/desk/packages" },
    { window: "endue.terminal", kind: "shell", folder: "/home" },
  ]);

  // At work in the folder the terminal is inside: a second link, to the terminal.
  await runIn(page, "/work/desk/packages");
  await step(page, 700);
  await expect(page.locator(".talk-link")).toHaveCount(2);
  await shot(page, "agent-folder-links");
  const drawn = (await links(page)).sort((a, b) => String(a.to).localeCompare(String(b.to)));
  expect(drawn).toEqual([
    { to: TERMINAL, over: false },
    { to: "local:claude", over: false },
  ]);

  // Done, the links go.
  await runIn(page, "/work/desk/packages", "done");
  await step(page, 700);
  await expect(page.locator(".talk-link")).toHaveCount(0);
});
