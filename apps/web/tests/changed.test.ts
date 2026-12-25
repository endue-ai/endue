// A page that changes on disk while it is open is read again (desk.files.revert): the person stays
// where they were in it. It went back to its top every time another program saved it.
import { describe, expect, it } from "vitest";
import { disk, file, mount } from "./harness";

const A = file("~/Sites/a.html");
const B = file("~/Sites/b.html");
const page = (text: string) => `<!doctype html><title>${text}</title><p>${text}</p>`;

describe("a page that changes on disk", () => {
  it("shows what is there now where the person was, and takes no focus", async () => {
    const files = { [A.path]: page("Alpha") };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.view.here = { down: 0.5, entry: 2 };
    const focused = m.view.focused;
    files[A.path] = page("Alpha, saved again");
    await m.host.command("desk.files.revert", A);
    expect(JSON.stringify(m.view.shown.at(-1))).toContain("saved again");
    expect(m.view.wheres.at(-1)).toEqual({ down: 0.5, entry: 2 });
    expect(m.view.focused).toBe(focused);
  });

  it("not on screen, it comes back where the person left it", async () => {
    const files = { [A.path]: page("Alpha"), [B.path]: page("Beta") };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.view.here = { down: 1 / 3 };
    await m.host.command("desk.files.visit", B);
    m.view.here = { down: 0.9 };
    const shown = m.view.shown.length;
    files[A.path] = page("Alpha, saved again");
    await m.host.command("desk.files.revert", A);
    expect(m.view.shown).toHaveLength(shown);
    await m.host.command("desk.buffers.show", A);
    expect(JSON.stringify(m.view.shown.at(-1))).toContain("saved again");
    expect(m.view.wheres.at(-1)).toEqual({ down: 1 / 3 });
  });
});
