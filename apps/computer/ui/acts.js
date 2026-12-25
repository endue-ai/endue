// What an agent does to the computer, in the desk's language. The core says it in English
// (computer.activity's `action`, written by desk-computer's control/describe.rs); an act this does
// not know is shown as the core said it.

/** @typedef {import("./words.js").Say} Say */

/** The acts, each with the values its message takes; `act`, `first` and `then` are acts themselves. */
/** @type {Array<[RegExp, string]>} */
const ACTS = [
  [/^(?<first>press .+?), then (?<then>press .+)$/, "act.then"],
  [/^(?<act>(?:(?:double-|triple-)?click|scroll) .+) at (?<at>\(.+\))$/, "act.at"],
  [/^click left$/, "act.clickLeft"],
  [/^click right$/, "act.clickRight"],
  [/^click middle$/, "act.clickMiddle"],
  [/^double-click left$/, "act.doubleLeft"],
  [/^double-click right$/, "act.doubleRight"],
  [/^double-click middle$/, "act.doubleMiddle"],
  [/^triple-click left$/, "act.tripleLeft"],
  [/^triple-click right$/, "act.tripleRight"],
  [/^triple-click middle$/, "act.tripleMiddle"],
  [/^scroll (?<count>\d+) lines? down$/, "act.scrollDown"],
  [/^scroll (?<count>\d+) lines? up$/, "act.scrollUp"],
  [/^scroll (?<count>\d+) lines? left$/, "act.scrollLeft"],
  [/^scroll (?<count>\d+) lines? right$/, "act.scrollRight"],
  [/^move the pointer to (?<to>.+)$/, "act.move"],
  [/^drag from (?<from>\(.+?\)) to (?<to>.+)$/, "act.drag"],
  [/^press (?<keys>.+)$/, "act.press"],
  [/^type (?<text>".*") \((?<count>\d+) characters\)$/, "act.typeLong"],
  [/^type (?<text>".*")$/, "act.type"],
  [/^(?<action>AX\w+) on element (?<path>\S+) of pid (?<pid>\d+)$/, "act.perform"],
  [/^focus element (?<path>\S+) of pid (?<pid>\d+)$/, "act.focus"],
  [/^unfocus element (?<path>\S+) of pid (?<pid>\d+)$/, "act.unfocus"],
  [/^set element (?<path>\S+) of pid (?<pid>\d+) to (?<text>".*")$/, "act.set"],
  [/^launch (?<app>.+)$/, "act.launch"],
  [/^activate the app of pid (?<pid>\d+)$/, "act.activate"],
  [/^hide the app of pid (?<pid>\d+)$/, "act.hide"],
  [/^quit the app of pid (?<pid>\d+)$/, "act.quit"],
  [/^force quit the app of pid (?<pid>\d+)$/, "act.forceQuit"],
];

/** @param {string} what @param {Say} t @returns {string} */
export function actText(what, t) {
  for (const [pattern, id] of ACTS) {
    const found = pattern.exec(what);
    if (!found) continue;
    /** @type {Record<string, string | number>} */
    const values = { ...found.groups };
    for (const name of ["act", "first", "then"])
      if (name in values) values[name] = actText(String(values[name]), t);
    if ("count" in values) values.count = Number(values.count);
    return t(id, values);
  }
  return what;
}
