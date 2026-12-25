// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { ENDUE_AGENT_VIEW, flipCard, loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { inspectPart } from "./inspect/inspect";
import { settle, testDesk } from "./test-desk";

const MISO = sampleAgentId(1);
const ENDPOINT = `https://api.endue.ai/api/public/v1/agents/${MISO}/invoke`;
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
  Reflect.deleteProperty(navigator, "clipboard");
});

const settled = async (times = 6) => {
  for (let i = 0; i < times; i++) await settle();
};

/** Miso's window on its Studio tab, with the board's `row` unfolded and its `action` pressed. */
async function reach(row: string, action: string, lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  await settled(4);
  press(el, `[data-key=studio-row-${row}]`);
  await settled(1);
  press(el, `[data-key=studio-${row}-${action}]`);
  await settled();
  const miso = desk.studio.records.find((r) => r.agent.id === MISO);
  if (!miso) throw new Error("no Miso");
  return { ...desk, el, miso };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const panel = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-inspector]");
const flip = async (el: HTMLElement, key: string, on: boolean) => {
  const box = panel(el)?.querySelector<HTMLInputElement>(`[data-switch=${key}]`);
  if (!box) throw new Error(`no switch ${key}`);
  box.checked = on;
  box.dispatchEvent(new Event("change"));
  await settled();
};
const box = (el: HTMLElement, key: string) =>
  panel(el)?.querySelector<HTMLInputElement>(`[data-switch=${key}]`);
const clipboard = () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  return copied;
};

describe("how requests reach an endue agent, in its window's inspector (ADR 0747)", () => {
  it("only_a_host_that_changes_them_opens_them_here", () => {
    for (const section of ["channel", "live", "api", "mcp"]) {
      expect(inspectPart(section, { reach: true })).toBe(section);
      expect(inspectPart(section)).toBeUndefined();
    }
  });

  it("a_channel_is_turned_off_and_disconnected_after_asking", async () => {
    const { el, miso, bridge } = await reach("channel", "add");
    expect(panel(el)?.dataset.inspector).toBe("channel");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Channel");
    const row = () => panel(el)?.querySelector("[data-channel=cp_sample1]");
    expect(row()?.querySelector(".studio-insp-label")?.textContent).toBe("Acme");
    expect(row()?.querySelector("[data-channel-status]")?.textContent).toBe("Connected");
    await flip(el, "cp_sample1", false);
    expect(miso.rows?.channels[0]?.status).toBe("inactive");
    expect(row()?.querySelector("[data-channel-status]")?.textContent).toBe("Off");
    expect(el.querySelector("[data-row=channel]")?.getAttribute("data-state")).toBe("off");
    press(row(), "[data-action=rc-channel-remove]");
    expect(row()?.textContent).toContain('Disconnect "Acme"? The bot token will be revoked.');
    press(row(), "[data-action=rc-channel-remove-yes]");
    await settled();
    expect(miso.rows?.channels).toEqual([]);
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe("No channels connected.");
    press(panel(el), "[data-action=rc-web-channel]");
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/channel`);
  });

  it("live_goes_public_only_after_asking_and_its_address_opens", async () => {
    const { el, miso, bridge } = await reach("live", "details");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Live");
    expect(box(el, "live")?.checked).toBe(false);
    expect(panel(el)?.querySelector("[data-live-address]")).toBeNull();
    await flip(el, "live", true);
    expect(miso.settings.live?.enabled).toBe(false);
    expect(panel(el)?.querySelector("[data-ask=live]")?.textContent).toContain(
      "Publish this agent on endue.live?",
    );
    press(panel(el), "[data-action=rc-live-publish]");
    await settled();
    expect(miso.settings.live?.enabled).toBe(true);
    expect(miso.agent.liveEnabled).toBe(true);
    expect(el.querySelector("[data-row=live]")?.getAttribute("data-state")).toBe("on");
    expect(panel(el)?.querySelector("[data-live-address] code")?.textContent).toBe(
      "endue.live/@miso",
    );
    press(panel(el), "[data-action=rc-live-open]");
    expect(bridge.fake.opened.at(-1)).toBe("https://endue.live/@miso");
    await flip(el, "live", false);
    expect(miso.settings.live?.enabled).toBe(false);
    expect(panel(el)?.querySelector("[data-ask=live]")).toBeNull();
  });

  it("a_key_is_issued_its_secret_shown_once_and_revoked_after_asking", async () => {
    const copied = clipboard();
    const { el, miso } = await reach("api", "add");
    expect(panel(el)?.querySelector("[data-endpoint] code")?.textContent).toBe(ENDPOINT);
    expect(panel(el)?.querySelector("pre")?.textContent).toContain('Bearer sk_..."');
    expect(panel(el)?.querySelector("[data-key-row=key_sample1]")?.textContent).toContain(
      "No usage history",
    );
    press(panel(el), "[data-action=rc-key-add]");
    const form = panel(el)?.querySelector("[data-form=api-key]");
    const name = form?.querySelector<HTMLInputElement>("[data-field=rc-key-name]");
    const days = form?.querySelector<HTMLSelectElement>("[data-field=rc-key-days]");
    if (!name || !days) throw new Error("no key form");
    name.value = "Back office";
    name.dispatchEvent(new Event("input"));
    days.value = "30";
    days.dispatchEvent(new Event("change"));
    press(form, "[data-action=rc-key-issue]");
    await settled();
    const secret = panel(el)?.querySelector<HTMLInputElement>("[data-field=rc-key-secret]")?.value;
    expect(secret).toMatch(/^sk_stub_/);
    expect(panel(el)?.querySelector("[data-issued]")?.textContent).toContain(
      "Back office key issued",
    );
    expect(panel(el)?.querySelector("pre")?.textContent).toContain(`Bearer ${secret}"`);
    expect(miso.rows?.apiKeys.map((k) => k.name)).toEqual(["Back office", "Calendar sync"]);
    expect(miso.rows?.apiKeys[0]?.expiresAt).toBeDefined();
    press(panel(el), "[data-action=rc-copy-secret]");
    await settled();
    expect(copied).toEqual([secret]);
    expect(panel(el)?.querySelector("[data-action=rc-copy-secret]")?.textContent).toBe("Copied");
    press(panel(el), "[data-action=rc-key-close]");
    expect(panel(el)?.querySelector("[data-issued]")).toBeNull();
    expect(panel(el)?.textContent).not.toContain(secret);
    const row = () => panel(el)?.querySelector("[data-key-row=key_sample1]");
    press(row(), "[data-action=rc-key-revoke]");
    press(row(), "[data-action=rc-key-revoke-yes]");
    await settled();
    expect(miso.rows?.apiKeys.map((k) => k.name)).toEqual(["Back office"]);
    expect(panel(el)?.querySelector("[role=status]")?.textContent).toBe(
      "Revoked. Calls with this key will be blocked within a minute.",
    );
  });

  it("mcp_runs_and_what_they_use_switch_and_a_copy_that_fails_says_so", async () => {
    const { el, miso } = await reach("mcp", "details", "ko");
    expect(box(el, "mcp-assets")?.disabled).toBe(true);
    await flip(el, "mcp", true);
    expect(miso.settings.mcp).toEqual({ enabled: true, assets: false });
    expect(box(el, "mcp-assets")?.disabled).toBe(false);
    await flip(el, "mcp-assets", true);
    expect(miso.settings.mcp).toEqual({ enabled: true, assets: true });
    expect(el.querySelector("[data-row=mcp]")?.getAttribute("data-state")).toBe("on");
    expect(panel(el)?.querySelector("[data-mcp=mcp-address] code")?.textContent).toBe(
      "https://api.endue.ai/mcp",
    );
    expect(panel(el)?.querySelector("[data-mcp=agent-id] code")?.textContent).toBe(MISO);
    press(panel(el), "[data-action=rc-copy-agent-id]");
    await settled();
    expect(panel(el)?.querySelector("[role=alert]")?.textContent).toBe(
      "복사에 실패했습니다. 값을 직접 선택해 복사해 주세요.",
    );
    await flip(el, "mcp", false);
    expect(miso.settings.mcp).toEqual({ enabled: false, assets: false });
  });
});
