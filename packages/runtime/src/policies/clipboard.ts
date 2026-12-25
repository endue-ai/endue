/**
 * desk.clipboard (ADR 0480): agents read and write the system clipboard through these commands,
 * never through clipboard.* themselves. desk.clipboard.read is irreversible with no risk, so the
 * core holds an agent's read for the person's card, unless the turn's line names the clipboard;
 * its answer says it came `from` the clipboard, data from other apps (ADR 0440), and a picture
 * goes to the brain as one (ADR 0466). desk.clipboard.write runs at once; when an agent wrote, a
 * notice offers Undo, which runs desk.clipboard.restore and puts the earlier text back.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { CLIPBOARD_TOOLS } from "../agent-specs";
import type { Commands } from "../commands";
import type { NoticeInput } from "../notify";
import { policyWords } from "./words";

export const CLIPBOARD_READ = "desk.clipboard.read";
export const CLIPBOARD_WRITE = "desk.clipboard.write";
export const CLIPBOARD_RESTORE = "desk.clipboard.restore";

const READ = { permission: "clipboard:read" } as const;
const WRITE = { permission: "clipboard:write" } as const;

export function installClipboardTools(
  commands: Commands,
  bridge: Pick<BridgeClient, "call">,
  notify: (input: NoticeInput) => unknown,
  say = policyWords(),
): void {
  commands.define(CLIPBOARD_READ, {
    owner: "desk",
    title: () => say("clipboardRead"),
    agent: CLIPBOARD_TOOLS.read,
    irreversible: true,
    run: async () => ({
      ...(await bridge.call("clipboard.read", { scope: READ })),
      from: "clipboard",
    }),
  });
  commands.define(CLIPBOARD_WRITE, {
    owner: "desk",
    title: () => say("clipboardWrite"),
    agent: CLIPBOARD_TOOLS.write,
    run: async (args, { caller }) => {
      const text = (args as { text?: unknown } | undefined)?.text;
      if (typeof text !== "string" || text === "") throw new Error("Give the text to copy");
      const { undo } = await bridge.call("clipboard.write", { text, scope: WRITE });
      if (caller?.startsWith("agent:")) {
        notify({
          caller: "desk",
          title: say("clipboardCopied"),
          level: "success",
          body: text.length > 80 ? `${text.slice(0, 79)}…` : text,
          ...(undo
            ? { actions: [{ label: say("undo"), command: CLIPBOARD_RESTORE, args: { undo } }] }
            : {}),
        });
      }
      return { copied: true };
    },
  });
  commands.define(CLIPBOARD_RESTORE, {
    owner: "desk",
    title: () => say("clipboardRestore"),
    run: async (args, { caller }) => {
      const undo = (args as { undo?: unknown } | undefined)?.undo;
      if ((caller && caller !== "desk") || typeof undo !== "string")
        throw new Error("Use Undo on the clipboard notice");
      return bridge.call("clipboard.restore", { undo, scope: WRITE });
    },
  });
}
