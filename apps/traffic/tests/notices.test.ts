// @vitest-environment jsdom
import { expect, it } from "vitest";
import { HOUR, MINUTE, placeOf } from "../ui/journal-lines.js";
import { $, words } from "./harness";
import { AS, lines, runOf, watching } from "./watching";

const ten = (networks: string[], countries: string[] = []) => ({ days: 10, networks, countries });
const engine = { kind: "app", name: "Engine" } as const;

it("one notice per owner and rule in an hour, and several in one sample become one that counts them", async () => {
  const reach = (...to: string[]) =>
    lines(["Engine Helper", 730, to.map((address): [string, number] => [address, 100])]);
  const window = await watching({
    rules: ["newNetwork"],
    usual: { "program Engine": ten([AS.kr], ["KR", "NZ", "JP", "DE"]) },
    connections: reach("192.0.2.10", "198.51.100.7"),
  });
  // Two new networks in one sample: one notice that counts the second.
  expect(window.notices.map(({ title, body }) => ({ title, body }))).toEqual([
    {
      title: "App: Engine reached a new network",
      body: "Engine Helper connected to Example Net (AS64500) in New Zealand, which it had not reached in the last 14 days. And 1 more.",
    },
  ]);
  // A third within the hour tells nothing; after the hour, a fourth tells again.
  window.computer.connections = reach("192.0.2.10", "198.51.100.7", "203.0.113.9");
  await window.pass(10 * MINUTE, 2_000);
  expect(window.notices).toHaveLength(1);
  window.computer.connections = reach("192.0.2.10");
  window.clock.advance(HOUR);
  await window.pass(10_000, 2_000);
  window.computer.connections = reach("192.0.2.10", "2001:db8:1::9");
  await window.pass(10_000, 2_000);
  expect(window.notices.map(({ body }) => body)).toEqual([
    expect.any(String),
    "Engine Helper connected to Only A Network (AS64504) in an unknown country, which it had not reached in the last 14 days.",
  ]);
  window.close();
});

it("a notice carries no address unless endue.traffic.notice-addresses is on", async () => {
  const usual = { "program Engine": ten([AS.nz], ["DE"]) };
  for (const [settings, said] of [
    [{}, ""],
    [{ "notice-addresses": false }, ""],
    [{ "notice-addresses": true }, " The address is 203.0.113.9."],
  ] as const) {
    const window = await watching({ rules: ["newNetwork"], usual, settings });
    expect(window.notices.map(({ body }) => body)).toEqual([
      `Engine Helper connected to Test Transit (AS64502) in Germany, which it had not reached in the last 14 days.${said}`,
    ]);
    if (!said) expect(window.notices[0]?.title).not.toContain("203.0.113.9");
    window.close();
  }
});

it("opening a notice shows the window at that arc", async () => {
  const window = await watching({
    rules: ["newNetwork"],
    usual: { "program Engine": ten([AS.nz], ["DE"]) },
  });
  expect(window.notices).toHaveLength(1);
  // Elsewhere in time, filtered to another owner.
  window.stage.view.set({ filter: { kind: "owner", value: "terminal" } });
  await window.settle();
  await window.invoke("desk.notify.open", { notificationId: "n1" });
  await window.settle();
  const id = placeOf(engine, "203.0.113.9");
  expect(window.stage.view.state).toMatchObject({ at: null, filter: null, selected: id });
  expect($("#detail").hidden).toBe(false);
  expect($("#detail-title").textContent).toBe("203.0.113.9");
  expect(window.ran.map(({ id: ran }) => ran)).toContain("desk.apps.open");
  // Not one of Traffic's: nothing moves.
  await window.invoke("desk.notify.open", { notificationId: "n9" });
  expect(window.stage.view.state.selected).toBe(id);
  window.close();
});

it("a notice is a sentence from the catalogs and carries no command line", async () => {
  for (const language of ["en", "ko"]) {
    const { t } = await words(language);
    const window = await watching({
      language,
      rules: ["runReachingOut", "newNetwork"],
      usual: { "program Engine": ten([AS.nz], ["DE"]), "project /work/site": ten([AS.jp], ["JP"]) },
      runs: [runOf()],
    });
    const named = (code: string) =>
      new Intl.DisplayNames(language, { type: "region" }).of(code) ?? code;
    const app = t("ownerNamed", { kind: t("owner.app"), name: "Engine" });
    expect(window.notices.map(({ title, body }) => ({ title, body }))).toEqual([
      {
        title: t("notice.runReachingOut.title", { agent: "claude", prompt: "Fix the login page" }),
        body: t("notice.runReachingOut.body", {
          network: t("network", { organisation: "Example Net", number: 64500 }),
          country: named("NZ"),
        }),
      },
      {
        title: t("notice.newNetwork.title", { owner: app }),
        body: t("notice.newNetwork.body", {
          ...{ program: "Engine Helper", days: 14, country: named("DE") },
          network: t("network", { organisation: "Test Transit", number: 64502 }),
        }),
      },
    ]);
    // The program's name, never what ps says it ran, and only the first line of the run's prompt.
    const all = JSON.stringify(window.notices);
    for (const never of ["/Applications", "engine-backend", "test-runner", "Then run the tests"])
      expect(all).not.toContain(never);
    window.close();
  }
});
