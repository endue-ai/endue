// The approval card (ADR 0078): an agent's irreversible call waiting for the person.
import { describeCaller, describePermission } from "./describe.js";
import { endsLines } from "./ends.js";

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {import("./describe.js").Caller} Caller
 * @typedef {"file" | "hunk" | "added" | "removed" | "same"} Change
 * @typedef {{ text: string, change: Change }} PreviewLine
 * @typedef {{ kind: string, lines: PreviewLine[], truncated: boolean }} Preview
 * @typedef {{ kind: "approval", approvalId: string, title: string, caller: Caller, action: string,
 *   target: string, preview: Preview | null, size: string, task: string | null,
 *   always: string | null, app: string | null, waiting: number, same: SameItem[] }}
 *   ApprovalModel
 * @typedef {{ approvalId: string, who: string, said: string }} SameItem the others of a reviewed
 *   card's command and scope (ADR 0542): who asks, and the first line of what it would do
 * @typedef {ApprovalModel} CardModel
 */

// The ids of an action's words: the card's title (with the caller's name) and the label of its target.
/** @type {Record<string, [string, string]>} */
const ACTIONS = {
  "fs.write": ["approval.title.fsWrite", "approval.action.fsWrite"],
  "proc.spawn": ["approval.title.procSpawn", "approval.action.procSpawn"],
  "net.fetch": ["approval.title.netFetch", "approval.action.netFetch"],
  "cmd.invoke": ["approval.title.cmdInvoke", "approval.action.cmdInvoke"],
  "web.act": ["approval.title.webAct", "approval.action.webAct"],
  // Eris keeping a fact in the person's memory (ADR 0096): the card asks before she remembers.
  "memory.remember": ["approval.title.memory", "approval.action.memory"],
  // An agent operating the computer (ADR 0123): the target is the app, the preview the act.
  "computer.input.click": ["approval.title.click", "approval.action.click"],
  "computer.input.move": ["approval.title.move", "approval.action.move"],
  "computer.input.drag": ["approval.title.drag", "approval.action.drag"],
  "computer.input.scroll": ["approval.title.scroll", "approval.action.scroll"],
  "computer.input.type": ["approval.title.type", "approval.action.type"],
  "computer.input.keys": ["approval.title.keys", "approval.action.keys"],
  "computer.ax.perform": ["approval.title.ax", "approval.action.ax"],
  // A field's text put in without the keyboard, also behind the person's window (ADR 0824).
  "computer.ax.set": ["approval.title.fill", "approval.action.fill"],
  "computer.apps.launch": ["approval.title.launch", "approval.action.launch"],
  "computer.apps.activate": ["approval.title.activate", "approval.action.activate"],
  "computer.apps.quit": ["approval.title.quit", "approval.action.quit"],
  // A verb down its app's ladder (ADR 0475): the preview says the verb and what it is about.
  "computer.do": ["approval.title.do", "approval.action.do"],
  // The computer itself (ADR 0465, ADR 0470): the target is the act.
  "system.act": ["approval.title.system", "approval.action.system"],
  // Another app's window moved, sized or closed (ADR 0476); the summary names the act.
  "computer.windows.act": ["approval.title.window", "approval.action.window"],
  // A document opened in an app (ADR 0477); the summary names the file and the app.
  "computer.files.open": ["approval.title.openFile", "approval.action.openFile"],
};

/**
 * The card's title for a caller, and the label of the target, in words.
 * @param {string} action
 * @param {string} name
 * @param {Say} t
 */
const actionOf = (action, name, t) => {
  const ids = ACTIONS[action];
  return {
    title: ids ? t(ids[0], { name }) : t("approval.title.other", { name, action }),
    label: ids ? t(ids[1]) : action,
  };
};

/**
 * A size in bytes, in words: "1 byte", "21 bytes", "1.5 KB", "3.2 MB".
 * @param {number} bytes
 * @param {Say} t
 * @param {string} [locale] how its number is written
 */
export function sizeLabel(bytes, t, locale = "en") {
  if (bytes < 1024) return t("size.bytes", { count: bytes });
  const tenths = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (bytes < 1024 * 1024) return t("size.kb", { size: tenths.format(bytes / 1024) });
  return t("size.mb", { size: tenths.format(bytes / (1024 * 1024)) });
}

/**
 * The preview's text as lines, each marked with what it is: a diff's file names, hunk headers,
 * added, removed and unchanged lines; any other preview's lines are unchanged text.
 * @param {PermApprovalData["preview"]} preview
 * @returns {Preview | null}
 */
export function previewOf(preview) {
  if (!preview) return null;
  const lines = preview.text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  /** @type {(line: string, index: number) => Change} */
  const change = (line, index) => {
    if (preview.kind !== "diff") return "same";
    if (index < 2) return "file";
    if (line.startsWith("@@")) return "hunk";
    if (line.startsWith("+")) return "added";
    if (line.startsWith("-")) return "removed";
    return "same";
  };
  return {
    kind: preview.kind,
    lines: lines.map((text, index) => ({ text, change: change(text, index) })),
    truncated: preview.truncated === true,
  };
}

/**
 * What "Allow for this conversation" lets through, in words; null when the call belongs to no
 * conversation.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function taskLabel(data, t) {
  if (!data.task) return null;
  const { scope } = describePermission(data.permission, t);
  const { target } = data;
  switch (data.action) {
    case "fs.write":
      return t("approval.task.fsWrite", { scope });
    case "net.fetch":
      return t("approval.task.netFetch", { scope });
    case "memory.remember":
      return t("approval.task.memory");
    case "web.act":
      return t("approval.task.web", { target });
    default:
      // A computer act's task covers the same app: its other input to it.
      return data.action.startsWith("computer.")
        ? t("approval.task.computer", { target })
        : t("approval.task.again", { target });
  }
}

/**
 * What "Always allow" keeps (ADR 0464), in words; null when the call can take no always grant.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function alwaysLabel(data, t) {
  if (!data.always) return null;
  const { label, scope } = describePermission(data.always, t);
  return t("approval.always", { what: label, scope });
}

/**
 * The preview, with what a restart, shut-down or log-out would end after it (ADR 0470).
 * @param {PermApprovalData["preview"]} preview
 * @param {import("./ends.js").Ends | undefined} ends
 * @param {Say} t
 * @returns {Preview | null}
 */
function withEnds(preview, ends, t) {
  const shown = previewOf(preview);
  if (!ends) return shown;
  const lines = endsLines(ends, t).map((text) => ({
    text,
    change: /** @type {Change} */ ("same"),
  }));
  return {
    kind: shown?.kind ?? "ends",
    lines: [...(shown?.lines ?? []), ...lines],
    truncated: shown?.truncated ?? false,
  };
}

/**
 * The preview in the person's words: the core's note on turning Wi-Fi off while the brain is remote
 * (ADR 0471) is said in their language.
 * @param {PermApprovalData} data
 * @param {Say} t
 * @returns {PermApprovalData["preview"]}
 */
function said(data, t) {
  const { preview } = data;
  if (data.action !== "system.act" || data.target !== "wifi-off" || !preview) return preview;
  return { ...preview, text: t("approval.offline") };
}

/** How the core starts the preview of an act that borrows the person's hands (ADR 0824). */
const BORROW = "borrow your mouse and keyboard: ";

/**
 * The preview of an act that borrows the person's mouse and keyboard while they work, the act alone;
 * null for any other card.
 * @param {PermApprovalData} data
 * @returns {PermApprovalData["preview"] | null}
 */
function borrowed(data) {
  const { preview } = data;
  if (!data.action.startsWith("computer.input.") || !preview?.text.startsWith(BORROW)) return null;
  return { ...preview, text: preview.text.slice(BORROW.length) };
}

/**
 * The card for an agent's call waiting for approval, with how many cards wait behind it.
 * @param {PermApprovalData} data
 * @param {AppInfo[]} apps
 * @param {number} waiting
 * @param {Say} t
 * @param {string} [locale]
 * @param {import("./ends.js").Ends} [ends] what it would end, once read
 * @param {PermApprovalData[]} [same] the others of its kind a review lists under it
 * @returns {ApprovalModel}
 */
export function approvalModel(data, apps, waiting, t, locale, ends, same = []) {
  const caller = describeCaller(data.caller, apps, t);
  const borrow = borrowed(data);
  const { title: asked, label } = actionOf(data.action, caller.name, t);
  const title = borrow ? t("approval.title.borrow", { name: caller.name }) : asked;
  return {
    kind: "approval",
    approvalId: data.approvalId,
    title,
    caller,
    action: label,
    target: data.target,
    preview: withEnds(borrow ?? said(data, t), ends, t),
    size: data.size === undefined ? "" : sizeLabel(data.size, t, locale),
    task: taskLabel(data, t),
    always: alwaysLabel(data, t),
    app: data.untilStopApp ? t("approval.untilStop", { app: data.untilStopApp }) : null,
    waiting,
    same: same.map((other) => ({
      approvalId: other.approvalId,
      who: describeCaller(other.caller, apps, t).name,
      said: (other.preview?.text ?? other.target).split("\n")[0] ?? "",
    })),
  };
}

/**
 * What the status line says once the person answered.
 * @param {PermApprovalData} data
 * @param {import("@endue-ai/bridge").ApprovalAnswer} answer
 * @param {AppInfo[]} apps
 * @param {Say} t
 */
export function answeredLabel(data, answer, apps, t) {
  const { name } = describeCaller(data.caller, apps, t);
  const said = { name, action: actionOf(data.action, name, t).label, target: data.target };
  if (answer === "deny") return t("status.denied", said);
  if (answer === "task") return t("status.allowedTask", said);
  if (answer === "always") return t("status.allowedAlways", said);
  if (answer === "app") return t("status.allowedApp", { name, app: data.untilStopApp ?? "" });
  return t("status.allowedOnce", said);
}
