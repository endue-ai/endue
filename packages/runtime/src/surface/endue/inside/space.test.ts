// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { loadEndue } from "../../../system/endue";
import { endueSpaceBody } from "../space";
import { settle, testDesk } from "../test-desk";

const id = "sp_sample001";
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanup.splice(0)) off();
  document.body.replaceChildren();
});

async function mount(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const view = endueSpaceBody(desk.ctx, id);
  if (view.off) cleanup.push(view.off);
  document.body.append(view.el);
  await settle();
  return { ...desk, el: view.el };
}

function click(el: HTMLElement, action: string) {
  const button = el.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  expect(button, action).not.toBeNull();
  button?.click();
}

it("browses the selected space's real room summaries and finds a topic in Korean UI", async () => {
  const { el } = await mount("ko");
  click(el, "browse-rooms");
  const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect(search.getAttribute("aria-label")).toBe("룸 검색");
  search.value = "launch MAIL";
  search.dispatchEvent(new Event("input"));
  expect(el.textContent).toContain("Copy");
  expect(el.textContent).not.toContain("Research");
  click(el, "room_sample1");
  expect(el.textContent).toContain("The launch mail");
  expect(el.textContent).toContain("읽지 않은 스레드");
  click(el, "rooms-back");
  expect(el.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("launch MAIL");
});

it("shows a failed rooms response separately from an empty directory and allows retry", async () => {
  const { el, store } = await mount();
  const read = store.get().endue.details[id];
  if (read?.state !== "ready") throw Error("missing space detail");
  store.set((s) => ({
    endue: {
      ...s.endue,
      details: {
        ...s.endue.details,
        [id]: {
          state: "ready",
          value: {
            ...read.value,
            rooms: [],
            problems: [{ part: "rooms", code: "io_error", message: "offline" }],
          },
        },
      },
    },
  }));
  click(el, "browse-rooms");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain("offline");
  expect(el.textContent).not.toContain("No rooms");
  click(el, "refresh-rooms");
  await settle();
  expect(el.textContent).toContain("Research");
});

it("continues in the resolved conversation, checks the space on follow-up and clears on sign-out", async () => {
  const { el, ctx, bridge } = await mount();
  const agentId = ctx.store.get().endue.spaces.find((s) => s.id === id)!.frontAgentId!;
  const conversationId = "cnv_space_front";
  Object.assign(ctx.runtime, {
    commands: {
      run: vi.fn().mockResolvedValue({
        spaceId: id,
        agentId,
        conversationId,
        state: "done",
        text: "First answer",
      }),
    },
  });
  const api = ctx.bridge.studio!.thread!;
  const messages = vi.spyOn(api, "messages").mockResolvedValue({
    messages: [
      { id: "msg_a", role: "assistant", text: "Saved answer", createdAt: "2026-11-01T00:00:00Z" },
    ],
    hasMore: false,
  });
  const send = vi.spyOn(api, "send").mockResolvedValue({ conversationId });
  el.querySelector<HTMLButtonElement>('[data-key="agent-question"]')!.click();
  const first = el.querySelector<HTMLTextAreaElement>("textarea")!;
  first.value = "First question";
  first.dispatchEvent(new Event("input"));
  el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await settle();
  click(el, "continue-conversation");
  await settle();
  expect(messages).toHaveBeenCalledWith(conversationId);
  expect(el.textContent).toContain("Saved answer");
  const line = el.querySelector<HTMLTextAreaElement>('[data-key="follow-up"]')!;
  line.value = "Go on";
  line.dispatchEvent(new Event("input"));
  el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await settle();
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ spaceId: id, agentId, conversationId, text: "Go on" }),
  );
  bridge.fake.setAccount({ state: "signed-out" });
  await settle();
  expect(el.textContent).not.toContain("Saved answer");
  expect(el.querySelector('[data-key="follow-up"]')).toBeNull();
});
