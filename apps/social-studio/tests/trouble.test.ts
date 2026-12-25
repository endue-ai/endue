// @vitest-environment jsdom
// What the writing side says when something does not work: where it says it, why, and what takes it
// back. The feed's own failure is in studio.test.ts, an account's answer in compose.test.ts.
import { describe, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { UNDO_MS } from "../ui/writer.js";
import {
  button,
  choose,
  click,
  drafting,
  items,
  type Mounted,
  ROOT,
  type,
  until,
} from "./drafting";
import { mount } from "./harness";

/** The files of a disk that can stop taking and giving them. */
class Disk extends Map<string, string> {
  broken = false;
  // A map fills itself through `set` before its own fields are there: not broken then.
  private answers() {
    if (this.broken) throw new StubError("io_error", "EIO: i/o error");
  }
  override set(path: string, content: string) {
    this.answers();
    return super.set(path, content);
  }
  override delete(path: string) {
    this.answers();
    return super.delete(path);
  }
  override keys() {
    this.answers();
    return super.keys();
  }
}
/** What the panel in `place` says, or undefined while it is not there. */
const said = (m: Mounted, place: string) => {
  const panel = m.$(place);
  return panel && !panel.hidden
    ? panel.querySelector(".desk-error-title")?.closest("[role]")?.textContent
    : undefined;
};
const LIST = ".drafts-error";
const DRAFT = ".compose-error";

describe("what does not work in the drafts", () => {
  it("a list that is not read says so over it, and Try again reads it", async () => {
    const files = new Disk([
      [`${ROOT}/one/draft.json`, '{"updated":"2026-11-20T09:00:00Z"}'],
      [`${ROOT}/one/post.md`, "Autumn drop"],
    ]);
    files.broken = true;
    const m = await mount({ items: items(), files });
    m.key("4");
    await until(m, () => said(m, LIST));
    expect(said(m, LIST)).toContain(
      "The drafts could not be read. The system reported a read or write error.",
    );
    expect(m.$$(".draft")).toHaveLength(0);
    files.broken = false;
    click(m.$(`${LIST} .desk-error-actions button`));
    await until(m, () => m.$(".draft"));
    expect(m.$(".draft-line")?.textContent).toBe("Autumn drop");
    expect(said(m, LIST)).toBeUndefined();
  });

  it("a draft that is not saved keeps its words and says so until a save works", async () => {
    const files = new Disk();
    const m = await drafting({ files });
    files.broken = true;
    type(m.$(".compose-text"), "Autumn drop");
    await until(m, () => said(m, DRAFT));
    expect(m.$(`${DRAFT} .desk-error-title`)?.textContent).toBe("The draft was not saved");
    expect(m.$(`${DRAFT} pre`)?.textContent).toContain("EIO");
    files.broken = false;
    type(m.$(".compose-text"), "Autumn drop today");
    await until(m, () => !said(m, DRAFT));
    expect(said(m, DRAFT)).toBeUndefined();
    expect([...files.values()]).toContain("Autumn drop today");
  });

  it("a new draft opens though it cannot be written yet, and Try again writes it", async () => {
    const files = new Disk([[`${ROOT}/`, ""]]);
    const m = await mount({ items: items(), files });
    m.key("4");
    await m.settle();
    files.broken = true;
    click(m.$(".compose-new"));
    await until(m, () => said(m, DRAFT));
    expect(m.$(".compose-editor")?.hidden).toBe(false);
    files.broken = false;
    click(m.$(`${DRAFT} .desk-error-actions button`));
    await until(m, () => !said(m, DRAFT));
    expect([...files.keys()].some((path) => path.endsWith("/draft.json"))).toBe(true);
  });

  it("a draft that does not open or go says so by the list, where it still is", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const files = new Disk();
      const m = await drafting({ files });
      type(m.$(".compose-text"), "Autumn drop");
      await m.settle();
      click(m.$(".compose-trash"));
      await until(m, () => m.$("#status button"));
      expect(m.$$(".draft")).toHaveLength(0);
      const trash = vi.spyOn(files, "delete").mockImplementation(() => {
        throw new StubError("permission_denied", "not yours");
      });
      await vi.advanceTimersByTimeAsync(UNDO_MS);
      await until(m, () => said(m, LIST));
      expect(said(m, LIST)).toContain(
        "The draft was not deleted. Permission to do this has not been",
      );
      expect(m.$$(".draft")).toHaveLength(1);
      trash.mockRestore();

      for (const path of [...files.keys()]) files.delete(path);
      click(m.$(".draft"));
      await until(m, () => said(m, LIST)?.includes("did not open"));
      expect(said(m, LIST)).toContain("The draft did not open. It is not there.");
      click(m.$(`${LIST} .desk-error-close`));
      expect(said(m, LIST)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a file that is not a picture is named, and one that is gone says why", async () => {
    const m = await drafting({ picked: ["~/notes.txt"] });
    click(m.$(".compose-add"));
    await until(m, () => said(m, DRAFT));
    expect(m.$(DRAFT)?.dataset.tone).toBe("warning");
    expect(said(m, DRAFT)).toContain("notes.txt is not a picture or a video");

    const gone = await drafting({ picked: ["~/Pictures/jacket.jpg"] });
    click(gone.$(".compose-add"));
    await until(gone, () => said(gone, DRAFT));
    expect(gone.$(`${DRAFT} .desk-error-title`)?.textContent).toBe("jacket.jpg was not added");
    expect(gone.$(`${DRAFT} .desk-error-cause`)?.textContent).toContain("It is not there.");
  });

  it("what keeps the key from publishing is why nothing was published", async () => {
    const m = await drafting({ refuse: { "account.connectors.status": "permission_denied" } });
    type(m.$(".compose-text"), "Hello");
    await choose(m, "endue.social/conn_1");
    await m.writer.actions.publish(["endue.social/conn_1"]);
    await m.settle();
    expect(m.$(`${DRAFT} .desk-error-title`)?.textContent).toBe("Nothing was published");
    expect(m.$(`${DRAFT} .desk-error-fix`)?.textContent).toBe(
      "Allow it in Permissions, then try again.",
    );
  });

  it("a suggestion that does not come says why, and goes once it is read", async () => {
    const m = await drafting();
    type(m.$(".compose-text"), "Autumn drop");
    await choose(m, "endue.social/conn_1");
    click(button(m, "Adapt for Instagram"));
    await until(m, () => m.asked.length > 0);
    m.host.emit({
      event: "brain.turn",
      data: { turnId: "turn_1", kind: "offline", text: "" },
    } as never);
    await until(m, () => said(m, ".help-error"));
    expect(said(m, ".help-error")).toContain(
      "No suggestion came back. The service could not be reached.",
    );
    expect(m.$(".help-answer")).toBeNull();
    click(m.$(".help-error .desk-error-close"));
    expect(said(m, ".help-error")).toBeUndefined();
  });

  it("why the posts were not read waits outside the drafts", async () => {
    const m = await mount({ items: items(), refuse: { "data.query": "permission_denied" } });
    expect(said(m, "#failed")).toContain("The posts could not be read");
    expect(m.$("#failed")?.dataset.tone).toBe("attention");
    m.key("4");
    await m.settle();
    expect(said(m, "#failed")).toBeUndefined();
    m.key("1");
    await m.settle();
    expect(said(m, "#failed")).toContain("The posts could not be read");
  });
});

describe("a reply or a deletion that does not go through", () => {
  const open = async (m: Mounted, words: string) => {
    click(m.$$("#list .row").find((r) => r.textContent?.includes(words)));
    await m.settle();
  };

  it("keeps the reply and says why in the network's words", async () => {
    const m = await mount({
      items: items(),
      answers: {
        "endue.social.post.reply": () => {
          throw new Error("Comments are closed on this post.");
        },
      },
    });
    await open(m, "Autumn drop");
    click(m.$(".talk-reply"));
    type(m.$(".talk-text"), "Thank you!");
    click(m.$(".talk-send"));
    await until(m, () => m.$(".talk-note .desk-error-title"));
    expect(m.$(".talk-note .desk-error-title")?.textContent).toBe(
      "The reply was not sent. Comments are closed on this post.",
    );
    expect(m.$<HTMLTextAreaElement>(".talk-text")?.value).toBe("Thank you!");
    click(m.$(".talk-note .desk-error-close"));
    expect(m.$(".talk-note")?.childElementCount).toBe(0);
  });

  it("with no answer it says to look before asking again", async () => {
    const m = await mount({ items: items(), refuse: { "cmd.invoke": "timeout" } });
    await open(m, "Our studio tour");
    click(m.$(".talk-delete"));
    click(document.querySelector("dialog .desk-btn-danger"));
    await until(m, () => m.$(".talk-note .desk-error-title"));
    expect(m.$(".talk-note [data-tone]")?.getAttribute("data-tone")).toBe("warning");
    expect(m.$(".talk-note")?.textContent).toContain(
      "Reddit may have done it already. Look there before trying again.",
    );
  });
});
