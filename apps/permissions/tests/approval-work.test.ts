// The card of a command line Eris runs in her conversation's folder (ADR 0892): the whole command,
// why it waits, everything it reaches beyond the folder, and what a yes for the conversation covers.
import { describe, expect, it } from "vitest";
import type { ApprovalWork, PermApprovalData } from "../../../packages/bridge/src/index";
import { approvalModel } from "../ui/approval.js";
import { workNotes } from "../ui/work.js";
import { mount } from "./harness";

const line = (work: Partial<ApprovalWork> = {}, task?: string): PermApprovalData => ({
  approvalId: "a-1",
  caller: "agent:eris",
  action: "proc.spawn",
  permission: { permission: "fs:work", folders: ["~/src/shop"], access: "edit" },
  target: "npm, node",
  preview: { kind: "command", text: "npm ci && node build.js" },
  ...(task ? { task } : {}),
  work: { turnId: "t1", folder: "~/src/shop", waits: ["outside"], ...work },
});

const handlers = {
  "app.list": () => ({ apps: [] }),
  "events.subscribe": () => ({ subscriptionId: "sub-1" }),
  "perm.list": () => ({ grants: [] }),
  "perm.approve": () => ({}),
};

describe("the card of a command line (ADR 0892)", () => {
  it("names the folder, shows the line whole, and says why it waits and what it reaches", async () => {
    const { host, view, settle } = await mount(handlers);
    const data = line({ hosts: ["registry.npmjs.org", "localhost"], why: "To build it." }, "t1");
    host.emit({ event: "perm.approval", data });
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({
      title: "Agent eris wants to run a command in ~/src/shop",
      action: "Run a program",
      target: "npm, node",
      preview: { kind: "command", lines: [{ text: "npm ci && node build.js" }] },
      notes: [
        "It connects to registry.npmjs.org and this computer’s own ports.",
        "Why: To build it.",
      ],
      lasts:
        "Allow also covers commands with the same programs in this folder, and what this one reaches, until the conversation ends.",
    });
  });

  it("says each thing nothing takes back, in the order given, and its Allow is for this once", async () => {
    const { messages } = await mount(handlers);
    const work = line({
      waits: ["elevates", "system", "deletes", "discards", "sends", "unconfined", "rule", "level"],
      write: ["~/Library/Caches/pip"],
      read: ["~/.npmrc", ".env"],
    });
    const model = approvalModel(work, [], 0, messages.t);
    expect(model.lasts).toBe("This is asked every time: Allow covers this call only.");
    expect(model.notes).toEqual([
      "It runs with administrator rights.",
      "It changes this computer, not only the folder.",
      "It deletes files or data.",
      "It throws away changes git has not kept.",
      "It sends or publishes something.",
      "It runs with all your rights, not kept to the folder.",
      "Your own rule says to ask.",
      "It changes ~/Library/Caches/pip.",
      "It reads ~/.npmrc and .env.",
    ]);
  });

  it("is said in the desk's language, every host of many named", async () => {
    const { messages } = await mount(handlers, undefined, "ko");
    const hosts = Array.from({ length: 20 }, (_, i) => `h${i}.example.com`);
    const [said] = workNotes({ folder: "~/a", waits: ["outside"], hosts }, messages.t, "ko");
    expect(said).toMatch(/^연결하는 곳: h0\.example\.com, .+ 및 h19\.example\.com\.$/u);
  });

  it("keeps any other held call as it was: no notes", async () => {
    const { messages } = await mount(handlers);
    const { work: _work, ...spawn } = line({}, "t1");
    const model = approvalModel(spawn, [], 0, messages.t);
    expect(model.title).toBe("Agent eris wants to run a program");
    expect(model.notes).toEqual([]);
    expect(model.lasts).toBe(
      "Allow also covers running npm, node again until the conversation ends.",
    );
  });
});
