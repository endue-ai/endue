// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { label, useMessages } from "../ui/say.js";
import { mounted } from "./conversation-harness";
import { catalog, say, words } from "./english";

const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

// The page on its own markup, worded in Korean, and worded again in German when the desk changes
// its language: what the person typed stays in the field.
describe("the Eris page in the desk's language", () => {
  it("shows Korean, follows a change to German, and keeps the typed line and the history", async () => {
    const h = mounted();
    const messages = await words("ko");
    useMessages(messages);
    label(document);
    expect(byId("say-text").placeholder).toBe(catalog("ko")["say.placeholder"]);
    expect(document.querySelector("#say .send")?.textContent).toBe(catalog("ko")["say.send"]);
    expect(document.documentElement.lang).toBe("ko");

    await h.send("hello");
    h.emit("started");
    h.emit("delta", "hi ");
    expect(document.querySelector("article[data-role=user] strong")?.textContent).toBe(
      catalog("ko")["conversation.you"],
    );
    byId("say-text").value = "half a thought";
    byId("say-text").setSelectionRange(2, 6);

    messages.set("de");
    await messages.ready;
    label(document);
    h.app.words();
    expect(byId("say-text").placeholder).toBe(catalog("de")["say.placeholder"]);
    expect(document.querySelector("#say .send")?.textContent).toBe(catalog("de")["say.send"]);
    expect(document.querySelector("article[data-role=user] strong")?.textContent).toBe(
      catalog("de")["conversation.you"],
    );
    expect(byId("say-text").value).toBe("half a thought");
    expect([byId("say-text").selectionStart, byId("say-text").selectionEnd]).toEqual([2, 6]);
    expect(document.documentElement.lang).toBe("de");
    useMessages(await words("en"));
    expect(say("say.send")).toBe("Send");
  });
});
