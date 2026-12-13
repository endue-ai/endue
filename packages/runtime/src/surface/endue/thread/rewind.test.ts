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
  return { ...desk, el };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const ask = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-rewind]");

describe("rewind from here in an endue agent's window (ADR 0751)", () => {
  it("rewinding_from_the_persons_line_asks_removes_and_gives_the_words_back", async () => {
    const { el, bridge } = await window();
    const rows = () => [...el.querySelectorAll<HTMLElement>(".thread-row[data-message]")];
    const mine = rows()
      .filter((r) => r.classList.contains("is-mine"))
      .at(-1);
    const id = mine?.getAttribute("data-message") ?? "";
    const held = rows().length;
    const below = rows().length - rows().findIndex((r) => r.getAttribute("data-message") === id);
    expect(ask(el)?.hidden).toBe(true);
    press(mine, "[data-action=rewind-message]");
    expect(ask(el)?.hidden).toBe(false);
    expect(ask(el)?.textContent).toContain(
      `This message and the ${below - 1} below it (${below} total) will be removed`,
    );
    expect(ask(el)?.textContent).toContain("Your message goes back into the input");
    press(ask(el), "[data-action=rewind-yes]");
    await settled();
    expect(ask(el)?.hidden).toBe(true);
    expect(rows()).toHaveLength(held - below);
    const kept = Object.values(bridge.fake.thread.messages).flat();
    expect(kept.some((m) => m.id === id)).toBe(false);
    expect(el.querySelector<HTMLTextAreaElement>(".thread-field")?.value).toBe(
      "Thanks. Can you go on?",
    );
  });

  it("a_message_already_rewound_says_so_in_korean", async () => {
    const { el, bridge } = await window("ko");
    const theirs = el.querySelector<HTMLElement>(".thread-row.is-agent[data-message]");
    const id = theirs?.getAttribute("data-message") ?? "";
    press(theirs, "[data-action=rewind-message]");
    expect(ask(el)?.textContent).not.toContain("입력창");
    for (const list of Object.values(bridge.fake.thread.messages)) {
      const at = list.findIndex((m) => m.id === id);
      if (at >= 0) list.splice(at, 1);
    }
    press(ask(el), "[data-action=rewind-yes]");
    await settled();
    expect(ask(el)?.querySelector("[role=alert]")?.textContent).toBe(
      "이미 되돌아간 메시지예요. 대화를 새로 불러올게요.",
    );
    press(ask(el), "[data-action=rewind-cancel]");
    expect(ask(el)?.hidden).toBe(true);
  });
});
