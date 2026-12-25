// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../../bridge/studio-fixtures";
import { loadEndue } from "../../../system/endue";
import { endueAgentBody } from "../agent";
import { settle, testDesk } from "../test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

const settled = async (times = 8) => {
  for (let i = 0; i < times; i++) await settle();
};

async function window(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settled();
  const field = el.querySelector<HTMLTextAreaElement>("[data-key=thread-field]");
  if (!field) throw new Error("no field");
  return { ...desk, el, field };
}

const type = async (field: HTMLTextAreaElement, value: string) => {
  field.value = value;
  field.dispatchEvent(new Event("input"));
  await settled();
};
const key = (field: HTMLTextAreaElement, k: string) =>
  field.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
const labels = (el: HTMLElement) =>
  [...el.querySelectorAll("[data-palette] [data-command]")].map((n) =>
    n.getAttribute("data-command"),
  );

describe("endue.ai's / palette in an agent's composer (ADR 0752)", () => {
  it("a_skill_command_is_picked_and_the_run_calls_it", async () => {
    const { el, field, bridge } = await window();
    await type(field, "/");
    expect(labels(el)).toEqual(["/rename", "/news digest", "/news brief", "/tone"]);
    await type(field, "/news d");
    expect(labels(el)).toEqual(["/news digest"]);
    key(field, "Enter");
    expect(field.value).toBe("/news digest ");
    expect(el.querySelector<HTMLElement>("[data-palette]")?.hidden).toBe(true);
    await type(field, "/news digest today");
    key(field, "Enter");
    await settled();
    expect(bridge.fake.thread.lines.at(-1)).toMatchObject({
      text: "/news digest today",
      invokedTool: "news__digest",
    });
    await type(field, "/tone kindly");
    key(field, "Enter");
    await settled();
    expect(bridge.fake.thread.lines.at(-1)?.invokedTool).toBeUndefined();
  });

  it("arrows_move_and_escape_closes", async () => {
    const { el, field } = await window();
    await type(field, "/");
    key(field, "ArrowDown");
    key(field, "ArrowDown");
    const selected = () =>
      el.querySelector("[data-palette] [aria-selected=true]")?.getAttribute("data-command");
    expect(selected()).toBe("/news brief");
    key(field, "ArrowUp");
    expect(selected()).toBe("/news digest");
    key(field, "Escape");
    expect(el.querySelector<HTMLElement>("[data-palette]")?.hidden).toBe(true);
    expect(field.value).toBe("/");
  });

  it("rename_renames_the_conversation_without_a_run_in_korean", async () => {
    const { el, field, bridge, studio } = await window("ko");
    const sent = bridge.fake.thread.lines.length;
    await type(field, "/rename ");
    key(field, "Enter");
    await settled();
    expect(el.querySelector("[data-palette-note]")?.textContent).toBe(
      "/rename 뒤에 새 이름을 적어 주세요.",
    );
    expect(field.value).toBe("/rename ");
    await type(field, "/rename 주간 회고");
    key(field, "Enter");
    await settled();
    expect(el.querySelector("[data-palette-note]")?.textContent).toBe("대화 이름을 바꿨어요.");
    expect(bridge.fake.thread.lines).toHaveLength(sent);
    expect(studio.conversations.some((c) => c.title === "주간 회고")).toBe(true);
  });
});
