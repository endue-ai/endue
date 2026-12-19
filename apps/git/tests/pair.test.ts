// @vitest-environment jsdom
// Git and Git Studio open each other: Git's header holds "Open Git Studio", which runs the desk's
// desk.apps.open; a failure is said on the status line and the status buffer stays as it was.
import { describe, expect, it } from "vitest";
import { mountDom } from "./dom-harness";
import { ROOT, repository, words } from "./harness";

/** The header's button with these words, among its actions. */
function headerButton(name: string): HTMLButtonElement {
  const actions = document.querySelector("header.desk-header .desk-header-actions");
  const found = [...(actions?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === name,
  );
  if (!found) throw new Error(`The header has no button named ${name}`);
  return found;
}

const opens = (ran: ReadonlyArray<{ name: string; args: unknown }>) =>
  ran.filter(({ name }) => name === "desk.apps.open");

describe("Git and Git Studio", () => {
  it("opens Git Studio from the header", async () => {
    const { host, settle } = await mountDom(repository(), 2, undefined, {
      "desk.apps.open": () => ({ opened: true }),
    });
    await host.command("endue.git.status", { path: ROOT });
    expect(words("pair.open")).toBe("Open Git Studio");
    const button = headerButton("Open Git Studio");
    expect(button.type).toBe("button");
    expect(button.classList).toContain("desk-btn");
    expect(button.classList).toContain("desk-btn-quiet");
    button.click();
    await settle();
    expect(opens(host.ran)).toEqual([
      { name: "desk.apps.open", args: { app: "endue.git-studio" } },
    ]);
    expect(document.querySelector("#status")?.textContent).toBe("");
  });

  it("names the button in the desk's language", async () => {
    await mountDom(repository(), 2, "ko");
    expect(words("pair.open", undefined, "ko")).not.toBe(words("pair.open"));
    headerButton(words("pair.open", undefined, "ko"));
  });

  it("says why Git Studio did not open", async () => {
    const { host, git, settle } = await mountDom(repository(), 2, undefined, {
      "desk.apps.open": () => {
        throw new Error("Git Studio is turned off");
      },
    });
    await host.command("endue.git.status", { path: ROOT });
    const tree = document.querySelector("#view") as HTMLElement;
    const before = { html: tree.innerHTML, label: tree.getAttribute("aria-label") };
    const runs = git.calls.length;
    headerButton(words("pair.open")).click();
    await settle();
    expect(opens(host.ran)).toHaveLength(1);
    const said = document.querySelector("#status")?.textContent ?? "";
    const [lead = ""] = words("error.openStudio", { reason: "\u0000" }).split("\u0000");
    expect(lead).not.toBe("");
    expect(said.startsWith(lead)).toBe(true);
    expect(said).toContain("Git Studio is turned off");
    expect({ html: tree.innerHTML, label: tree.getAttribute("aria-label") }).toEqual(before);
    expect(tree.hidden).toBe(false);
    expect(git.calls).toHaveLength(runs);
  });
});
