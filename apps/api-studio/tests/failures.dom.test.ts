// @vitest-environment jsdom
// What a send, the assistant and a folder say when they fail: what happened, why, and what to do,
// never a code; an agent reads the same in English.
import { beforeEach, expect, it, vi } from "vitest";
import { type ErrorPanel, errorPanel } from "../../../packages/ui/src/index";
import { failure } from "../ui/actions.js";
import { createAsker, sayError } from "../ui/ai-ask.js";
import { createApp, type Tab } from "../ui/app.js";
import { createEngine, EngineError } from "../ui/engine.js";
import { failedText } from "../ui/result-words.js";
import type { Studio } from "../ui/studio.js";
import { responsePane } from "../ui/view-response.js";
import { say, speak } from "./words";

beforeEach(() => void speak());

const denied = Object.assign(new Error("proc:spawn is not granted"), { code: "permission_denied" });
const refusing = () => ({
  call: vi.fn(async (method: string) => {
    if (method === "perm.request") return { granted: false };
    throw denied;
  }),
  onEvent: () => () => {},
});
const drawn = (panel: ErrorPanel) => errorPanel(document, panel);

it("curl that may not run says so, and an agent reads why in English", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: a request of the fields the engine reads
  const prep = { method: "GET", url: "https://example.com", headers: [], settings: {} } as any;
  const error = await createEngine(refusing())
    .send(prep)
    .promise.then(
      () => new EngineError("curl started.", { id: "" }),
      (caught: EngineError) => caught,
    );
  expect(error).toMatchObject({
    message: "Could not start curl. Permission to do this has not been given.",
    said: { id: "curl.start" },
    kind: "denied",
  });
  const response = { ...failure(error.message), said: error.said, cause: error.cause };
  const korean = speak("ko");
  const { el } = responsePane({} as Studio, { ...createApp().blank(), response } as Tab);
  expect(el.querySelector(".desk-error-page h2")?.textContent).toBe(
    korean.t("curl.start").replace(/\.$/, ""),
  );
});

it("curl's own words say why there is no response, with the names that are not defined", () => {
  const send = vi.fn();
  const explain = vi.fn();
  const response = failure("Could not resolve host: {{host}}.example", ["host"]);
  const tab = { ...createApp().blank(), response } as Tab;
  const { el } = responsePane({ send, explain } as unknown as Studio, tab);
  const page = el.querySelector(".desk-error-page") as HTMLElement;
  expect(page.querySelector("h2")?.textContent).toBe(say("res.failedTitle"));
  expect(page.textContent).toContain("Could not resolve host");
  expect(page.querySelector(".desk-error-also")?.textContent).toBe(
    say("res.notDefined", { names: "{{host}}" }),
  );
  const [ask, again] = page.querySelectorAll<HTMLButtonElement>(".desk-error-actions button");
  ask?.click();
  again?.click();
  expect(explain).toHaveBeenCalledWith(tab);
  expect(send).toHaveBeenCalledWith(tab);
});

it("the assistant that may not ask the brain says where to allow it", async () => {
  const error = await createAsker(refusing())
    .ask("Why?", { name: "answer", description: "", schema: {} })
    .catch((caught: unknown) => caught);
  const panel = drawn(sayError(error)());
  expect(panel.textContent).toContain("Allow it in Permissions");
  expect(panel.querySelector(".desk-error-title")?.textContent).toContain("ask the brain");
});

it("a toast says what failed and then why, whoever said it", () => {
  const sentence = say("coll.saveFailed");
  expect(failedText(sentence, denied)).toBe(
    `${sentence} Permission to do this has not been given.`,
  );
  expect(failedText(sentence, new Error("The disk is full."))).toBe(
    `${sentence} The disk is full.`,
  );
  expect(
    failedText(sentence, { said: { id: "coll.badJson", params: { path: "a.json", error: "x" } } }),
  ).toBe(`${sentence} ${say("coll.badJson", { path: "a.json", error: "x" })}`);
});
