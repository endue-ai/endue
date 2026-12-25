// A document that changes on disk while it is open is read again (desk.files.revert): the person
// stays where they were in it. It went back to the first page every time another program saved it.
import { describe, expect, it } from "vitest";
import { disk, file, mount } from "./harness";
import { utf8 } from "./zip";

const A = file("~/Documents/a.rtf");
const B = file("~/Documents/b.rtf");
const rtf = (text: string) => utf8(`{\\rtf1\\ansi ${text}\\par}`);
const THIRD = { at: { page: 2, down: 0.5, across: 0 }, zoom: 1.5 };

describe("a document that changes on disk", () => {
  it("shows its new text where the person was, at their zoom, and takes no focus", async () => {
    const files = { [A.path]: rtf("Alpha") };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.view.here = THIRD;
    const focused = m.view.focused;
    files[A.path] = rtf("Alpha, saved again");
    await m.host.command("desk.files.revert", A);
    expect(JSON.stringify(m.view.shown.at(-1))).toContain("saved again");
    expect(m.view.wheres.at(-1)).toEqual(THIRD);
    expect(m.view.focused).toBe(focused);
  });

  it("goes where the person went while it was read", async () => {
    const files = { [A.path]: rtf("Alpha") };
    const plain = disk(files);
    const read = plain["fs.read"];
    if (!read) throw new Error("the disk reads");
    let during = () => {};
    const m = await mount({
      handlers: {
        ...plain,
        "fs.read": (params, caller) => {
          during();
          return read(params, caller);
        },
      },
    });
    await m.host.command("desk.files.visit", A);
    m.view.here = { at: { page: 0, down: 0, across: 0 }, zoom: null };
    during = () => {
      m.view.here = THIRD;
    };
    await m.host.command("desk.files.revert", A);
    expect(m.view.wheres.at(-1)).toEqual(THIRD);
  });

  it("not on screen, it comes back where the person left it", async () => {
    const files = { [A.path]: rtf("Alpha"), [B.path]: rtf("Beta") };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.view.here = { ...THIRD, zoom: null };
    await m.host.command("desk.files.visit", B);
    m.view.here = { at: { page: 0, down: 0.1, across: 0 }, zoom: null };
    const shown = m.view.shown.length;
    files[A.path] = rtf("Alpha, saved again");
    await m.host.command("desk.files.revert", A);
    expect(m.view.shown).toHaveLength(shown);
    await m.host.command("desk.buffers.show", A);
    expect(JSON.stringify(m.view.shown.at(-1))).toContain("saved again");
    expect(m.view.wheres.at(-1)).toEqual({ ...THIRD, zoom: null });
  });
});
