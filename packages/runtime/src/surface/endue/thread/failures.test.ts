// @vitest-environment jsdom
// What a conversation says when a call of it fails (ADR 0932): each by what was being done, in the
// desk's words, with what the service answered behind Details.
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../../bridge/studio-fixtures";
import type { StudioThreadBridge } from "../../../bridge/types";
import { loadEndue } from "../../../system/endue";
import { endueAgentBody } from "../agent";
import { settle, testDesk } from "../test-desk";

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});
const settled = async () => {
  for (let i = 0; i < 8; i++) await settle();
};

const WROTE = "endue.ai answered 503: no healthy upstream";
const refused = (method: string) => async (): Promise<never> => {
  const error = new Error(`${method}: io_error: ${WROTE}`);
  throw Object.assign(error, { name: "BridgeCallError", method, code: "io_error" });
};

/** Miso's window, whose newest conversation has a run in flight; `before` it opens. */
async function open(before?: (thread: StudioThreadBridge) => void, lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const thread = desk.bridge.studio?.thread;
  if (!thread) throw new Error("the stub has no conversations");
  before?.(thread);
  const { el, off } = endueAgentBody(desk.ctx, sampleAgentId(1));
  if (off) offs.push(off);
  document.body.append(el);
  await settled();
  const panels = () => [...el.querySelectorAll<HTMLElement>(".thread-main .desk-error-panel")];
  return { ...desk, thread, el, panels };
}
const title = (panel: Element | undefined) =>
  panel?.querySelector(".desk-error-title")?.textContent;
const raw = (panel: Element | undefined) => panel?.querySelector("details pre")?.textContent;
const again = (panel: Element | undefined) =>
  panel?.querySelector<HTMLButtonElement>(".desk-error-actions button");

/** Write `line` in the composer and send it. */
function say(el: HTMLElement, line: string): HTMLTextAreaElement {
  const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
  if (!field) throw new Error("no composer");
  field.value = line;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
  return field;
}

describe("a conversation that fails", () => {
  it("a_read_that_fails_says_so_and_try_again_reads_it", async () => {
    let read: StudioThreadBridge["messages"] | undefined;
    const { el, thread, panels } = await open((thread) => {
      read = thread.messages;
      thread.messages = refused("studio.messages.list");
    });
    expect(panels()).toHaveLength(1);
    expect(title(panels()[0])).toBe(
      "Could not read it. The service had a problem of its own. Try again in a while.",
    );
    expect(raw(panels()[0])).toContain(WROTE);
    expect(el.querySelector(".thread-row[data-message]")).toBeNull();
    if (read) thread.messages = read;
    again(panels()[0])?.click();
    await settled();
    expect(panels()).toHaveLength(0);
    expect(el.querySelector(".thread-row[data-message]")).not.toBeNull();
  });

  it("a_line_that_fails_goes_back_to_its_field_and_has_no_second_button", async () => {
    const { el, panels } = await open((thread) => {
      thread.send = refused("studio.chat.send");
    });
    const field = say(el, "Move it to Friday");
    await settled();
    expect(title(panels()[0])).toBe(
      "Could not send. The service had a problem of its own. Try again in a while.",
    );
    expect(raw(panels()[0])).toContain(WROTE);
    expect(again(panels()[0])).toBeNull();
    expect(field.value).toBe("Move it to Friday");
  });

  it("a_stop_that_fails_is_said_under_the_run_and_goes_when_the_run_ends", async () => {
    const { el, bridge, thread, panels } = await open(undefined, "ko");
    bridge.fake.thread.hold();
    say(el, "금요일로 옮겨 줘");
    await settled();
    thread.stop = refused("studio.chat.stop");
    el.querySelector<HTMLButtonElement>("[data-action=stop]")?.click();
    await settled();
    expect(title(panels()[0])).toBe(
      "중지하지 못했습니다. 서비스 쪽에 문제가 생겼습니다. 조금 뒤에 다시 시도하세요.",
    );
    expect(el.querySelector("[data-run]")?.contains(panels()[0] ?? null)).toBe(true);
    bridge.fake.thread.held()?.end("금요일로 옮겼습니다.");
    await settled();
    expect(panels()).toHaveLength(0);
    expect(el.querySelector(".thread-row:last-of-type")?.textContent).toContain("옮겼습니다");
  });
});
