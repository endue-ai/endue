// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { ENDUE_AGENT_VIEW, flipCard, loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { settle, testDesk } from "./test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

const settled = async (times = 6) => {
  for (let i = 0; i < times; i++) await settle();
};

async function studio(
  lang: "en" | "ko" = "en",
  before?: (desk: ReturnType<typeof testDesk>) => void,
) {
  const desk = testDesk(lang);
  desk.signIn();
  before?.(desk);
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  await settled(4);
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
const texts = (el: ParentNode | null | undefined, selector: string) =>
  [...(el?.querySelectorAll(selector) ?? [])].map((n) => n.textContent);

describe("an endue agent's connectors and devices in its window's inspector (ADR 0745)", () => {
  it("a_connection_is_added_switched_and_removed_after_asking", async () => {
    const { el, miso, bridge } = await studio();
    press(el, "[data-key=studio-connectors-add]");
    expect(panel(el)?.dataset.inspector).toBe("connectors");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Connectors");
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe("No connectors connected.");
    press(panel(el), "[data-action=res-connector-add]");
    await settled();
    expect(texts(panel(el), "[data-connection] .studio-insp-label")).toEqual([
      "Gmail (ada@example.com)",
      "Notion",
    ]);
    press(
      panel(el)?.querySelector("[data-connection=conn_gmail]"),
      "[data-action=res-connector-add-one]",
    );
    await settled();
    expect(miso.connectors?.map((c) => c.connectionId)).toEqual(["conn_gmail"]);
    const id = miso.connectors?.[0]?.id ?? "";
    expect(
      panel(el)?.querySelector(`[data-connector="${id}"] .studio-insp-hint`)?.textContent,
    ).toBe("gmail · Active");
    const box = panel(el)?.querySelector<HTMLInputElement>(`[data-switch="${id}"]`);
    if (!box) throw new Error("no switch");
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await settled();
    expect(miso.connectors?.[0]?.enabled).toBe(false);
    // What is on the agent is not offered again; a new service connects on endue.ai.
    press(panel(el), "[data-action=res-connector-add]");
    await settled();
    expect(texts(panel(el), "[data-connection] .studio-insp-label")).toEqual(["Notion"]);
    press(panel(el), "[data-action=res-web-connectors]");
    await settled(2);
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/connectors`);
    press(panel(el), "[data-action=res-connector-add-cancel]");
    press(panel(el)?.querySelector(`[data-connector="${id}"]`), "[data-action=res-remove]");
    expect(panel(el)?.textContent).toContain('Remove the "Gmail (ada@example.com)" connector?');
    press(panel(el), "[data-action=res-remove-yes]");
    await settled();
    expect(miso.connectors).toEqual([]);
  });

  it("a_device_becomes_the_default_and_is_detached_after_asking", async () => {
    const { el, miso } = await studio("en", ({ studio: stub }) => {
      const rows = stub.records.find((r) => r.agent.id === MISO)?.rows;
      rows?.devices.push({ id: "dev_mini", kind: "computer", name: "Mac mini", workspace: false });
    });
    press(el, "[data-key=studio-row-devices]");
    await settled();
    expect(panel(el)?.dataset.inspector).toBe("devices");
    expect(texts(panel(el), "[data-device] .studio-insp-label")).toEqual(["MacBook", "Mac mini"]);
    press(panel(el)?.querySelector("[data-device=dev_mini]"), "[data-action=res-default]");
    await settled();
    expect(miso.rows?.devices.find((d) => d.id === "dev_mini")?.isDefault).toBe(true);
    expect(panel(el)?.querySelector("[data-device=dev_mini] [data-default]")?.textContent).toBe(
      "Default",
    );
    expect(panel(el)?.querySelector("[data-device=dev_mini] [data-action=res-default]")).toBeNull();
    press(panel(el)?.querySelector("[data-device=dev_sample1]"), "[data-action=res-detach]");
    expect(panel(el)?.textContent).toContain('Remove "MacBook" from this agent?');
    press(panel(el), "[data-action=res-detach-yes]");
    await settled();
    expect(miso.rows?.devices.map((d) => d.id)).toEqual(["dev_mini"]);
  });

  it("a_failed_change_says_why_and_speaks_the_desks_language", async () => {
    const { el, studio: stub } = await studio("ko");
    press(el, "[data-key=studio-row-devices]");
    await settled();
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("디바이스");
    stub.setSignedIn(false);
    press(panel(el)?.querySelector("[data-device=dev_sample1]"), "[data-action=res-detach]");
    press(panel(el), "[data-action=res-detach-yes]");
    await settled();
    // Signed out is no fault: it waits for the person, and says so.
    const said = panel(el)?.querySelector(".desk-error-panel");
    expect(said?.getAttribute("role")).toBe("status");
    expect(said?.querySelector(".desk-error-title")?.textContent).toBe(
      "저장하지 못했습니다. 로그아웃되어 있습니다. 로그인한 뒤 다시 시도하세요.",
    );
  });
});
