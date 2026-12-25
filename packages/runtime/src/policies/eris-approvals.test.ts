import { BridgeClient, browserStub, stubCommands } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ERIS_APPROVALS } from "../core/defaults";
import { CHECK_SETTING } from "../eris/check";
import { PolicyHub } from "../hub";
import { WORK_MINUTES, WORK_RULES, WORK_STEPS, WORK_TOKENS } from "../work/settings";
import { CORE_ERIS_APPROVALS, CORE_ERIS_CHECK, mirrorEris } from "./eris-approvals";

function desk() {
  const bridge = new BridgeClient(browserStub(stubCommands(() => undefined).handlers));
  const hub = new PolicyHub(bridge);
  const inCore = async (key: string) =>
    ((await bridge.call("settings.get", { key })) as { value?: unknown }).value;
  return { bridge, settings: hub.settings, inCore };
}

describe("Eris's settings in the core", () => {
  it("the check switch reaches the core, so turned off she is no longer asked to check", async () => {
    const { bridge, settings, inCore } = desk();
    settings.set(CHECK_SETTING, false);
    const eris = mirrorEris(settings, bridge);
    await eris.synced;
    expect(await inCore(CORE_ERIS_CHECK)).toBe(false);

    settings.set(CHECK_SETTING, true);
    await vi.waitFor(async () => expect(await inCore(CORE_ERIS_CHECK)).toBe(true));
    eris.stop();
    settings.set(CHECK_SETTING, false);
    await new Promise((done) => setTimeout(done, 10));
    expect(await inCore(CORE_ERIS_CHECK)).toBe(true);
  });

  it("the approval level reaches the core as before, and a value the core holds is not written again", async () => {
    const { bridge, settings, inCore } = desk();
    await bridge.call("settings.set", { key: CORE_ERIS_CHECK, value: true });
    settings.set(ERIS_APPROVALS, "every");
    const calls = vi.spyOn(bridge, "call");
    const eris = mirrorEris(settings, bridge);
    await eris.synced;
    expect(await inCore(CORE_ERIS_APPROVALS)).toBe("every");
    const written = calls.mock.calls
      .filter(([method]) => method === "settings.set")
      .map(([, params]) => (params as { key: string }).key);
    expect(written).toEqual([CORE_ERIS_APPROVALS]);
    eris.stop();
  });

  it("the rules for her commands and her limits in a folder reach the core (ADR 0892)", async () => {
    const { bridge, settings, inCore } = desk();
    settings.set(WORK_RULES, "deny git push");
    const eris = mirrorEris(settings, bridge);
    await eris.synced;
    expect(await inCore("eris.work-rules")).toBe("deny git push");
    settings.set(WORK_STEPS, 400);
    settings.set(WORK_MINUTES, 15);
    settings.set(WORK_TOKENS, 2_000_000);
    const limits = () =>
      Promise.all(["steps", "minutes", "tokens"].map((name) => inCore(`eris.work-${name}`)));
    await vi.waitFor(async () => expect(await limits()).toEqual([400, 15, 2_000_000]));
    // Taken back, the core reads none again.
    settings.set(WORK_RULES, "");
    await vi.waitFor(async () => expect(await inCore("eris.work-rules")).toBe(""));
    eris.stop();
  });
});
