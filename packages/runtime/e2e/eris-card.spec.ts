import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// Her answer card at the app's 1280×800 (ADR 0637): desk.eris.card, as her brain calls it, shows a
// two-series chart in her card beside her, inside the desk, with a line per series and a legend.
test.use({ viewport: { width: 1280, height: 800 } });

test("Eris's answer card draws a two-series chart beside her", async ({ page }) => {
  await openShell(page);
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card", {
      title: "Rain this week",
      chart: {
        kind: "line",
        entries: [
          { title: "Mon", group: "Seoul", value: 3 },
          { title: "Mon", group: "Busan", value: 7 },
          { title: "Tue", group: "Seoul", value: 5 },
          { title: "Tue", group: "Busan", value: 2 },
        ],
      },
    }),
  );
  await step(page, 100);
  const seen = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(".eris-said .eris-card");
    const chart = card?.querySelector("desk-universal-view");
    const root = chart?.shadowRoot;
    const box = card?.getBoundingClientRect();
    const lines = root ? [...root.querySelectorAll("polyline")] : [];
    return {
      title: card?.querySelector(".eris-card-title")?.textContent ?? null,
      lines: lines.map((line) => line.getAttribute("class")),
      colours: lines.map((line) => getComputedStyle(line).stroke),
      legend: root
        ? [...root.querySelectorAll(".chart-legend-name")].map((n) => n.textContent)
        : [],
      inside: !!box && box.left >= 0 && box.top >= 0 && box.right <= 1280 && box.bottom <= 800,
      tall: box?.height ?? 0,
    };
  });
  expect(seen.title).toBe("Rain this week");
  expect(seen.lines).toEqual(["line series-1", "line series-2"]);
  // Each series has its own colour from the theme's chart tokens.
  expect(new Set(seen.colours).size).toBe(2);
  expect(seen.legend).toEqual(["Seoul", "Busan"]);
  expect(seen.inside).toBe(true);
  expect(seen.tall).toBeGreaterThan(100);
});
