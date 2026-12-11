// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, computer, end, json, listening, take } from "./harness";
import { QUARTER, told, WATCH, watching } from "./watching";

const PORTS = [4001, 4002, 4003, 4004, 4005];

/** Each sentence of a catalog as a pattern its parameters fill. */
function sentences(language: string) {
  const catalog = json(`messages/${language}.json`) as Record<string, string | object>;
  const forms = Object.values(catalog).flatMap((one) =>
    typeof one === "string" ? [one] : Object.values(one).map(String),
  );
  const literal = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  return forms.map((form) => new RegExp(`^${literal(form).replace(/\\?\{\w+\}/g, ".+")}$`, "s"));
}

describe("notices", () => {
  it("five changes in one sample give one notice with the count, and opening it shows those five rows", async () => {
    const window = await watching(PORTS.map(WATCH.port));
    await window.pass(QUARTER, 1_000);
    for (const [at, port] of PORTS.entries())
      take(window.computer, listening(900 + at, [port], { command: "node serve.js" }));
    await window.pass(QUARTER, 1_000);
    expect(told(window)).toEqual([
      {
        title: "5 changes to what Ports watches",
        body: "On ports 4001, 4002, 4003, 4004, and 4005.",
      },
    ]);

    // The desk's open of that notice: the window, narrowed to those five.
    const shown = window.shown();
    await window.invoke("desk.notify.open", { notificationId: window.notices[0]?.notificationId });
    expect(window.shown()).toBe(shown + 1);
    expect(window.app.state.filters).toEqual({ ports: PORTS });
    expect(window.app.state.shown.map(({ port }) => port).sort()).toEqual(PORTS);
    expect($("#other").hidden).toBe(false);
    window.close();
  });

  for (const language of ["en", "ko"])
    it(`a notice is a catalog sentence and carries no command line (${language})`, async () => {
      const secret = "--auth-token s3cr3t-value";
      const watches = [WATCH.port(4000), WATCH.port(4001), WATCH.port(4002), WATCH.memory()];
      const window = await watching(watches, computer(), { language });
      await window.pass(QUARTER, 1_000);
      take(window.computer, listening(900, [4000], { command: `node serve.js ${secret}` }));
      await window.pass(QUARTER, 1_000);
      take(window.computer, listening(901, [4001], { command: `node a.js ${secret}`, ppid: 620 }));
      take(window.computer, listening(902, [4002], { command: `node b.js ${secret}`, ppid: 620 }));
      await window.pass(QUARTER, 1_000);
      end(window.computer, 900);
      await window.pass(QUARTER, 1_000);
      // Left behind in the project's folder, holding 600 MB.
      take(
        window.computer,
        listening(950, [4200], { command: `node w.js ${secret}`, rss: 614_400 }),
      );
      await window.pass(QUARTER, 1_000);

      expect(window.notices).toHaveLength(4);
      const known = sentences(language);
      for (const { title, body } of told(window)) {
        expect(
          known.some((sentence) => sentence.test(title)),
          title,
        ).toBe(true);
        expect(
          known.some((sentence) => sentence.test(body)),
          body,
        ).toBe(true);
        for (const part of ["s3cr3t", "•••", "auth-token", ".js"])
          expect(`${title} ${body}`, part).not.toContain(part);
      }
      window.close();
    });

  it("open to the network and a project's listeners are told once per change", async () => {
    const window = await watching([WATCH.network(), WATCH.project("app")]);
    await window.pass(QUARTER, 1_000);
    expect(window.notices).toEqual([]);

    const away = { address: "*", folder: "/Users/person/Sites", ppid: 620 };
    take(window.computer, listening(960, [4100], { command: "node serve.js", ...away }));
    await window.pass(QUARTER, 1_000);
    expect(told(window)).toEqual([
      {
        title: "Port 4100 is open to the network",
        body: "node (Terminal tab: zsh) can be reached from other computers.",
      },
    ]);
    await window.pass(3 * QUARTER, 1_000);
    expect(window.notices).toHaveLength(1);

    take(window.computer, listening(970, [4300], { command: "node api.js", ppid: 620 }));
    await window.pass(3 * QUARTER, 1_000);
    end(window.computer, 970);
    await window.pass(3 * QUARTER, 1_000);
    expect(told(window).slice(1)).toEqual([
      { title: "app: port 4300 opened", body: "node (Terminal tab: zsh) listens on it." },
      { title: "app: port 4300 closed", body: "node no longer listens on it." },
    ]);
    window.close();
  });
});
