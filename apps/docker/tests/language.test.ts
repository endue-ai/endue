// The desk's language, followed live: the controller words the header again and asks the view to
// word everything it holds, without reading anything from docker again and without a new state.
import { describe, expect, it } from "vitest";
import { DAEMON_DOWN, VERSION_DOWN } from "./fixtures";
import { engine, mount, type Script } from "./harness";
import { say, words } from "./words";

const SOCKET = "unix:///Users/me/.docker/run/docker.sock";

/** A CLI whose engine does not answer. */
const down: Script = (call) =>
  call.args[0] === "version"
    ? { stdout: VERSION_DOWN, stderr: DAEMON_DOWN, code: 1 }
    : { stderr: DAEMON_DOWN, code: 1 };

describe("the window in the desk's language", () => {
  it.each(["ko", "ja", "zh", "fr", "de"] as const)(
    "starts in %s, with the engine's problem worded in it",
    async (language) => {
      const m = await mount({ script: down, language });
      const messages = await words(language);
      expect(m.view.headers.at(-1)?.problem).toBe(
        messages.t("error.notReachableAt", { at: SOCKET }),
      );
      expect(m.view.headers.at(-1)?.problem).not.toBe(say("error.notReachableAt", { at: SOCKET }));
      expect(m.view.relabels).toBeGreaterThan(0);
    },
  );

  it("words the header and the view again when the language changes, and reads nothing again", async () => {
    const m = await mount({ script: down });
    expect(m.view.headers.at(-1)?.problem).toBe(say("error.notReachableAt", { at: SOCKET }));
    const [calls, relabels, shown, saved] = [
      m.docker.calls.length,
      m.view.relabels,
      m.view.shown.length,
      JSON.stringify(m.host.state),
    ];
    const de = await words("de");

    m.host.language("de");
    await m.settle();
    expect(m.view.relabels).toBe(relabels + 1);
    expect(m.view.headers.at(-1)?.problem).toBe(de.t("error.notReachableAt", { at: SOCKET }));
    // Nothing was asked of docker, no list was shown anew and no state was saved over.
    expect(m.docker.calls).toHaveLength(calls);
    expect(m.view.shown).toHaveLength(shown);
    expect(JSON.stringify(m.host.state)).toBe(saved);

    m.host.language("ko");
    await m.settle();
    expect(m.view.relabels).toBe(relabels + 2);
    expect(m.view.headers.at(-1)?.problem).toBe(
      (await words("ko")).t("error.notReachableAt", { at: SOCKET }),
    );
  });

  it("keeps what the person had on screen: the list, the marks and the pane", async () => {
    const m = await mount({ script: engine() });
    await m.app.showList("containers");
    const lists = m.view.lists.length;
    const panes = m.view.panes.length;
    m.host.language("fr");
    await m.settle();
    expect(m.view.relabels).toBeGreaterThan(0);
    // The view words what it holds itself: no list is pushed again and no pane is reopened.
    expect(m.view.lists).toHaveLength(lists);
    expect(m.view.panes).toHaveLength(panes);
    expect(m.app.current()).toBe("containers");
  });
});
