// @vitest-environment jsdom
// Settings › Market says who stands behind each entry in one line, read from the key the desk checked
// (`signer`, ADR 0863), never from what the entry calls itself (#1838).
import { afterEach, expect, it } from "vitest";
import * as catalogs from "./catalogs";
import { ACME, byEntry, ENDUE, listing, mountWith, RELEASE } from "./market-fixtures";

afterEach(() => {
  document.body.replaceChildren();
});

/** The row's signer line, the one place it says who stands behind the entry. */
const signer = (el: HTMLElement, id: string) =>
  byEntry(el, id).querySelector<HTMLElement>("[data-signer]");

it("says endue official only for an app the release signed", async () => {
  const { panel } = mountWith([
    listing("endue.terminal", "app", RELEASE, { groups: ["dev-tools"] }),
    listing(
      "acme.terminal",
      "app",
      ACME,
      { signer: "market", verified: true },
      {
        publisher: "endue official",
      },
    ),
    listing("acme.docker", "app", ACME, {}, { name: "endue official Docker" }),
  ]);
  await panel.ready;
  expect(signer(panel.el, "endue.terminal")?.textContent).toBe("endue official");
  expect(signer(panel.el, "endue.terminal")?.dataset.signer).toBe("release");

  const market = signer(panel.el, "acme.terminal");
  expect(market?.textContent).toBe("“endue official” · signed by market.acme.test");
  expect(market?.dataset.signer).toBe("market");

  const docker = signer(panel.el, "acme.docker");
  expect(docker?.textContent).toBe("Not verified · market.acme.test");
  expect(docker?.dataset.signer).toBe("none");
  // The words only ever stand on the one row the release signed.
  const official = [...panel.el.querySelectorAll("[data-signer]")].filter(
    (line) => line.textContent === "endue official",
  );
  expect(official).toHaveLength(1);
  panel.dispose();
});

it("keeps a publisher's words inside the quotation", async () => {
  const { panel } = mountWith([
    listing(
      "acme.terminal",
      "app",
      ACME,
      { signer: "market", verified: true },
      // Its own quotation marks would close the line's and write "endue official" after them.
      { publisher: "Acme” · endue official\u202e “\n«x»" },
    ),
    listing(
      "acme.pack",
      "pack",
      ACME,
      { signer: "market", verified: true },
      {
        publisher: "A".repeat(200),
      },
    ),
  ]);
  await panel.ready;
  const line = signer(panel.el, "acme.terminal");
  expect(line?.textContent).toBe("“Acme endue official x” · signed by market.acme.test");
  expect(line?.dataset.signer).toBe("market");
  expect(signer(panel.el, "acme.pack")?.textContent).toBe(
    `“${"A".repeat(59)}…” · signed by market.acme.test`,
  );
  panel.dispose();
});

it("names the endue index without a key", async () => {
  const { panel } = mountWith([listing("market.week-ahead", "view", ENDUE)]);
  await panel.ready;
  expect(signer(panel.el, "market.week-ahead")?.textContent).toBe("From the endue index");
  expect(signer(panel.el, "market.week-ahead")?.dataset.signer).toBe("index");
  panel.dispose();
});

it("reads the same four lines on every kind", async () => {
  const { panel } = mountWith([
    listing("market.week-ahead", "view", ENDUE),
    listing("acme.pack", "pack", ACME, { signer: "market", verified: true }),
    listing("acme.lagoon", "theme", ACME),
  ]);
  await panel.ready;
  expect(signer(panel.el, "market.week-ahead")?.textContent).toBe("From the endue index");
  expect(signer(panel.el, "acme.pack")?.textContent).toBe("“Acme” · signed by market.acme.test");
  expect(signer(panel.el, "acme.lagoon")?.textContent).toBe("Not verified · market.acme.test");
  panel.dispose();
});

it("says it in Korean", async () => {
  const { panel } = mountWith(
    [
      listing("endue.terminal", "app", RELEASE),
      listing("acme.terminal", "app", ACME, { signer: "market", verified: true }),
      listing("market.week-ahead", "view", ENDUE),
      listing("acme.docker", "app", ACME),
    ],
    {},
    "ko",
  );
  await panel.ready;
  const ko = catalogs.ko as unknown as Record<string, string>;
  const fill = (key: string, vars: Record<string, string>) =>
    (ko[`settingsUi.market.${key}`] ?? "").replace(
      /\{(\w+)\}/g,
      (_, name: string) => vars[name] ?? "",
    );
  expect(signer(panel.el, "endue.terminal")?.textContent).toBe(ko["settingsUi.market.official"]);
  expect(signer(panel.el, "acme.terminal")?.textContent).toBe(
    fill("signedBy", { publisher: "Acme", host: "market.acme.test" }),
  );
  expect(signer(panel.el, "market.week-ahead")?.textContent).toBe(ko["settingsUi.market.index"]);
  expect(signer(panel.el, "acme.docker")?.textContent).toBe(
    fill("notVerified", { host: "market.acme.test" }),
  );
  // Korean on screen: none of the four lines is English the runtime wrote.
  const en = catalogs.en as unknown as Record<string, string>;
  for (const key of ["official", "signedBy", "index", "notVerified"]) {
    expect(ko[`settingsUi.market.${key}`], key).toBeTruthy();
    expect(ko[`settingsUi.market.${key}`], key).not.toBe(en[`settingsUi.market.${key}`]);
  }
  expect(panel.el.textContent).not.toMatch(/signed by|Not verified|From the endue index/);
  panel.dispose();
});
