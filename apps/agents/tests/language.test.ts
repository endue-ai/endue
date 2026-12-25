// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { failureWords } from "../../../packages/ui/src/index";
import { follow } from "../ui/say.js";
import { createView } from "../ui/view.js";
import { catalog, app as folder } from "./english";
import { type Handlers, mount, settle } from "./harness";

// The page on its own markup (ui/index.html), drawn in another language, and drawn again when the
// desk changes it: what the person typed stays where it was typed.
const SESSION = join(folder, "../../packages/ui/src/elements/agent-session/messages");
const PAGE = readFileSync(join(folder, "ui/index.html"), "utf8");
const words = (language: string, id: string) => catalog(language)[id] as string;
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

async function page(language: string, local?: Handlers) {
  const body = /<body>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  const holder: { app?: Awaited<ReturnType<typeof mount>>["app"] } = {};
  const on = () => holder.app as NonNullable<typeof holder.app>;
  const actions = {
    home: vi.fn(),
    create: vi.fn(),
    studio: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
    signIn: vi.fn(),
    boardAgent: vi.fn(),
    openRow: vi.fn(),
    stopRun: vi.fn(),
    save: vi.fn(),
    act: vi.fn(),
    entry: vi.fn(),
    confirmDelete: vi.fn(),
    cancelDelete: vi.fn(),
    catalogPage: vi.fn(),
    facet: (facet?: string) => on().facet(facet),
    filter: (change: never) => on().filter(change),
    chat: { send: vi.fn(), stop: vi.fn(), access: vi.fn(), fresh: vi.fn(), link: vi.fn() },
    flow: { mode: vi.fn(), find: vi.fn(), select: vi.fn(), use: vi.fn(), build: vi.fn() },
  };
  const view = createView(document, actions as never);
  const mounted = await mount({ language, view, ...(local ? { local } : {}) });
  holder.app = mounted.app;
  view.words();
  follow(
    mounted.messages,
    () => view.words(),
    () => mounted.app.redraw(),
  );
  await settle(mounted.host);
  return mounted;
}

describe("the page in the desk's language", () => {
  it("shows German at first, and follows a change to Korean keeping the search typed", async () => {
    const { messages } = await page("de");
    expect(byId("title").textContent).toBe(words("de", "title"));
    expect(byId("refresh").textContent).toBe(words("de", "bar.refresh"));
    expect(byId("search").placeholder).toBe(words("de", "search.example"));
    expect(document.documentElement.lang).toBe("de");
    expect(document.querySelector(".presence")?.textContent).toMatch(
      /Arbeitet|Online|Offline|Braucht/,
    );

    const search = byId("search");
    search.value = "mi";
    search.dispatchEvent(new Event("input"));
    messages.set("ko");
    await messages.ready;
    expect(byId("refresh").textContent).toBe(words("ko", "bar.refresh"));
    expect(byId("search").placeholder).toBe(words("ko", "search.example"));
    expect(byId("search").value).toBe("mi");
    expect(document.documentElement.lang).toBe("ko");
    expect(document.querySelector("#source-chips .chip")?.textContent).toContain(
      words("ko", "chip.all"),
    );
  });

  it("keeps what was typed in an inspector's field when the language changes", async () => {
    const { app, host, messages } = await page("en");
    app.studio("endue:ag_miso", "identity");
    await settle(host);
    const name = byId("field-name");
    expect(document.querySelector("label[for=field-name]")?.textContent).toBe(
      words("en", "field.displayName"),
    );
    name.value = "Miso the second";
    messages.set("de");
    await messages.ready;
    expect(document.querySelector("label[for=field-name]")?.textContent).toBe(
      words("de", "field.displayName"),
    );
    expect(byId("field-name").value).toBe("Miso the second");
    expect(byId("inspector-title").textContent).toBe(words("de", "facet.profile"));
  });

  it("shows a conversation, and a refusal to read it, in the desk's language", async () => {
    const { app, host, messages } = await page("de", {
      "agents.transcript": () => {
        throw new StubError("permission_denied", "refused");
      },
      "perm.request": () => ({ granted: false }),
    });
    app.studio("local:claude");
    await app.chat("claude").open("a-session");
    await settle(host);
    const read = () => byId("studio-reader").shadowRoot?.textContent ?? "";
    const session = JSON.parse(readFileSync(join(SESSION, "de.json"), "utf8"));
    expect(read()).toContain(session.details);
    const denied = failureWords(new StubError("permission_denied", ""), "de");
    const trouble = byId("chat-trouble");
    expect(trouble.querySelector(".desk-error-title")?.textContent).toBe(
      `${words("de", "chat.historyFailed")} ${denied.cause} ${denied.fix}`,
    );
    expect(trouble.querySelector(".desk-error-actions button")).not.toBeNull();
    messages.set("ko");
    await messages.ready;
    expect(read()).not.toContain(session.details);
  });
});
