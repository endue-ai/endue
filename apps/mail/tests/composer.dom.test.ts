// @vitest-environment jsdom
// The composer's Send (CT-10): one send at a time, "Sending…" while it goes, and a failure that keeps
// the draft and says why.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createComposer } from "../ui/composer.js";
import { Failure } from "../ui/words.js";
import { say } from "./say";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

function mount(send: () => Promise<unknown>) {
  document.documentElement.innerHTML = page.replace(/<script[\s\S]*?<\/script>/g, "");
  const root = document.getElementById("composer") as HTMLFormElement;
  const actions = { edit: vi.fn(), send: vi.fn(send), discard: vi.fn(), close: vi.fn() };
  const composer = createComposer(root, actions, say);
  composer.show(
    { id: "d1", to: "a@example.com", cc: "", bcc: "", subject: "Hi", body: "Text" } as never,
    [],
  );
  const button = root.querySelector<HTMLButtonElement>("[type=submit]") as HTMLButtonElement;
  return { root, actions, button };
}

it("send_waits_as_sending_and_does_not_send_twice", async () => {
  let done: (value?: unknown) => void = () => {};
  const { root, actions, button } = mount(() => new Promise((resolve) => (done = resolve)));
  root.requestSubmit();
  root.requestSubmit();
  expect(actions.send).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe(say("composer.sending"));
  done();
  await vi.waitFor(() => expect(button.textContent).toBe(say("send")));
  expect(button.disabled).toBe(false);
});

it("a_failed_send_keeps_the_draft_and_says_why", async () => {
  const { root, actions, button } = mount(async () => {
    throw new Failure(
      "failed.send",
      {},
      "Could not send.",
      new Error("The server refused this message."),
    );
  });
  root.requestSubmit();
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  const problems = root.querySelector<HTMLElement>(".problems");
  expect(problems?.hidden).toBe(false);
  expect(problems?.querySelector(".desk-error-title")?.textContent).toBe(
    `Could not send. The server refused this message. ${say("composer.kept")}`,
  );
  expect(root.querySelector<HTMLTextAreaElement>("[name=body]")?.value).toBe("Text");
  // Try again sends the same draft.
  problems?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await vi.waitFor(() => expect(actions.send).toHaveBeenCalledTimes(2));
});
