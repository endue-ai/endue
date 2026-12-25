// The approval card (ADR 0078): an agent's irreversible call waiting for the person.
import { describeCaller, describePermission } from "./describe.js";
import { endsLines } from "./ends.js";
import { workNotes } from "./work.js";

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {import("./describe.js").Caller} Caller
 * @typedef {"file" | "hunk" | "added" | "removed" | "same"} Change
 * @typedef {{ text: string, change: Change }} PreviewLine
 * @typedef {{ kind: string, lines: PreviewLine[], truncated: boolean }} Preview
 * @typedef {{ kind: "approval", approvalId: string, title: string, caller: Caller, action: string,
 *   target: string, preview: Preview | null, size: string, notes: string[], lasts: string,
 *   risk: { title: string, text: string } | null, waiting: number, same: SameItem[] }}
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
  // A field's text put in without the keyboard, also behind the person's window (ADR 0830).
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
  // Several acts in one app asked once (ADR 0885); the summary lists every step.
  "computer.plan": ["approval.title.plan", "approval.action.plan"],
  // A document opened in an app (ADR 0477); the summary names the file and the app.
  "computer.files.open": ["approval.title.openFile", "approval.action.openFile"],
  // A web page opened in a browser (ADR 0986); the summary names its address and the browser.
  "computer.pages.open": ["approval.title.openPage", "approval.action.openFile"],
};

/** What an act on the computer may cost, and the id of its words (ADR 0896). */
/** @type {Record<string, string>} */
const RISKS = {
  pay: "approval.risk.pay",
  delete: "approval.risk.delete",
  run: "approval.risk.run",
  send: "approval.risk.send",
  record: "approval.risk.record",
  move: "approval.risk.move",
  agree: "approval.risk.agree",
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

// Programs that run whatever their arguments say (ADR 0941): shells, interpreters and the programs
// that start another. The core keeps a run's always grant by its program alone, so one Allow of
// `bash -c 'ls'` would let every later bash line through: their Allow never lasts.
const RUNS_ANYTHING = new Set(
  (
    "sh bash zsh fish dash ksh mksh csh tcsh nu xonsh pwsh powershell cmd node deno bun ruby perl " +
    "php lua luajit tclsh osascript jxa swift env sudo doas su xargs nohup nice timeout time exec " +
    "command eval npx bunx pnpx"
  ).split(" "),
);

/**
 * Whether a program runs whatever its arguments say: by its name, any folder and `.exe` dropped,
 * and every Python by its version.
 * @param {string} command
 */
export function runsAnything(command) {
  const name = (command.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "");
  return RUNS_ANYTHING.has(name) || /^python[\d.]*$/.test(name);
}

/**
 * What the card's one Allow answers (ADR 0941): the longest answer the core offers for this call.
 * The always grant the approval names, else the rest of its conversation, else this call alone: a
 * call the core asks every time offers neither. A lasting grant of a program that runs anything is
 * not taken. Eris's words never give a lasting grant (`packages/runtime/src/eris/ask-approvals.ts`).
 * @param {PermApprovalData} data
 * @returns {"always" | "task" | "once"}
 */
export function allowAnswer(data) {
  const keeps = data.always;
  const lasting =
    keeps && !(keeps.permission === "proc:spawn" && keeps.commands.some(runsAnything));
  return lasting ? "always" : data.task ? "task" : "once";
}

/**
 * What Allow lets through, in words, by the answer it gives.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function lastsLabel(data, t) {
  const answer = allowAnswer(data);
  if (answer === "always") return alwaysLabel(data, t);
  if (answer === "task") return taskLabel(data, t);
  if (coversMore(data)) return t("approval.restOfRequest", { target: data.target });
  return t("approval.onlyThis");
}

/** Costs a yes to Eris covers more of, in the same app or site, for the rest of a request. */
const COVERED = new Set(["delete", "send", "record", "move", "agree"]);

/**
 * Whether Allow also covers more of the same for the rest of the person's request (ADR 0974), as the
 * core keeps it (`approval_given.rs`): an act of Eris's in an app or on a site that is known, and
 * that neither pays, runs code, quits by force nor lists a plan.
 * @param {PermApprovalData} data
 */
function coversMore(data) {
  if (data.caller !== "agent:eris" || !data.turn || !COVERED.has(data.risk ?? "")) return false;
  if (data.action === "web.act") return data.target.startsWith("http");
  if (data.action === "computer.plan" || data.action === "computer.apps.quit") return false;
  return data.action.startsWith("computer.") && /\(.+\)$/u.test(data.target);
}

/**
 * What an Allow for the rest of the conversation lets through, in words.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function taskLabel(data, t) {
  if (data.work) return t("approval.task.work");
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
 * What a lasting Allow keeps (ADR 0464), in words.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function alwaysLabel(data, t) {
  if (!data.always) return "";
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

/** How the core starts the preview of an act that borrows the person's hands (ADR 0830). */
const BORROW = "borrow your mouse and keyboard: ";

/**
 * The preview of an act that borrows the person's mouse and keyboard while they work, the act alone;
 * null for any other card.
 * @param {PermApprovalData} data
 * @returns {PermApprovalData["preview"] | null}
 */
function borrowed(data) {
  const { preview } = data;
  if (!data.action.startsWith("computer.") || !preview?.text.startsWith(BORROW)) return null;
  return { ...preview, text: preview.text.slice(BORROW.length) };
}

/**
 * What the act may cost, in words (ADR 0896): the core read it from the control's name, its app or
 * its key, and such an act asks whatever the person allowed the app. A cost this card has no words for says only that.
 * @param {PermApprovalData} data
 * @param {Say} t
 */
function riskOf(data, t) {
  if (!data.risk) return null;
  const words = RISKS[data.risk];
  return { title: t("approval.risk.title"), text: words ? t(words) : "" };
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
  const { name } = caller;
  const { title: asked, label } = actionOf(data.action, name, t);
  const title = borrow
    ? t("approval.title.borrow", { name })
    : data.work
      ? t("approval.title.work", { name, folder: data.work.folder })
      : asked;
  return {
    kind: "approval",
    approvalId: data.approvalId,
    title,
    caller,
    action: label,
    target: data.target,
    preview: withEnds(borrow ?? said(data, t), ends, t),
    risk: riskOf(data, t),
    size: data.size === undefined ? "" : sizeLabel(data.size, t, locale),
    notes: workNotes(data.work, t, locale),
    lasts: lastsLabel(data, t),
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
