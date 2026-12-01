// A folder's own git settings that start a program (a clean or smudge filter, a text conversion, a
// credential helper, an ssh command, a merge driver...). A folder can come with them: one copied or
// downloaded whole brings its `.git/config`, and `git status` alone runs a clean filter. Before git
// first runs in a folder the runner reads them (`git config` runs nothing); one the person's own
// settings (global, system) hold the same way is theirs and stays. The others are asked about once,
// and when the person does not trust the folder each is replaced, for every call there, by a
// stand-in that runs nothing of the folder's: an empty filter, `cat` for a text conversion, git's
// own text merge, the person's own helper or program, or git's default.

/** `git config` arguments that list every setting with where it comes from, includes followed. */
export const LIST_SETTINGS = Object.freeze([
  "config",
  "--list",
  "--show-scope",
  "--includes",
  "-z",
]);

/** The scopes a folder brings with it. */
const FOLDER = new Set(["local", "worktree"]);
/** The person's own scopes. */
const PERSON = new Set(["global", "system"]);

/**
 * The settings whose value is a program git starts, and the stand-in for one the folder brings.
 * `null` takes the person's own value back (a list setting starts over with theirs).
 * @type {Array<[RegExp, string | null]>}
 */
const RUNS = [
  [/^filter\..+\.(clean|smudge|process)$/i, ""],
  [/^diff\..+\.textconv$/i, "cat"],
  [/^diff\..+\.command$/i, ""],
  [/^diff\.external$/i, ""],
  [/^merge\..+\.driver$/i, "git merge-file %A %O %B"],
  [/^credential\.(.+\.)?helper$/i, null],
  [/^core\.sshcommand$/i, "ssh"],
  [/^core\.askpass$/i, ""],
  [/^gpg\.program$/i, "gpg"],
  [/^gpg\.openpgp\.program$/i, "gpg"],
  [/^gpg\.x509\.program$/i, "gpgsm"],
  [/^gpg\.ssh\.program$/i, "ssh-keygen"],
  [/^gpg\.ssh\.defaultkeycommand$/i, ""],
  [/^remote\..+\.uploadpack$/i, "git-upload-pack"],
  [/^remote\..+\.receivepack$/i, "git-receive-pack"],
  [/^core\.gitproxy$/i, null],
];

/** @typedef {{ scope: string, key: string, value: string }} Setting */

/** `git config --list --show-scope -z` output as settings, in the order git reads them. */
export function parseSettings(/** @type {string} */ stdout) {
  /** @type {Setting[]} */
  const settings = [];
  const parts = stdout.split("\0");
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const scope = parts[at] ?? "";
    const entry = parts[at + 1] ?? "";
    const cut = entry.indexOf("\n");
    const key = cut < 0 ? entry : entry.slice(0, cut);
    settings.push({ scope, key, value: cut < 0 ? "" : entry.slice(cut + 1) });
  }
  return settings;
}

/** The folder's settings that start a program the person's own settings do not hold as it is. */
export function foreignPrograms(/** @type {Setting[]} */ settings) {
  const theirs = new Set(
    settings.filter((s) => PERSON.has(s.scope)).map((s) => `${s.key.toLowerCase()}=${s.value}`),
  );
  return settings.filter(
    (s) =>
      FOLDER.has(s.scope) &&
      RUNS.some(([pattern]) => pattern.test(s.key)) &&
      !theirs.has(`${s.key.toLowerCase()}=${s.value}`),
  );
}

/** The `-c` flags that put a stand-in in place of each of `foreign`. */
export function standIns(/** @type {Setting[]} */ foreign, /** @type {Setting[]} */ settings) {
  /** @type {string[]} */
  const flags = [];
  const done = new Set();
  for (const { key } of foreign) {
    const name = key.toLowerCase();
    if (done.has(name)) continue;
    done.add(name);
    const stand = RUNS.find(([pattern]) => pattern.test(key))?.[1];
    const own = settings.filter((s) => PERSON.has(s.scope) && s.key.toLowerCase() === name);
    if (name === "core.gitproxy") {
      // A proxy list cannot start over: git:// is not used in this folder instead.
      flags.push("-c", "protocol.git.allow=never");
    } else if (stand === null) {
      flags.push("-c", `${key}=`);
      for (const s of own) flags.push("-c", `${key}=${s.value}`);
    } else {
      flags.push("-c", `${key}=${own.at(-1)?.value ?? stand ?? ""}`);
    }
    const filter = /^(filter\..+)\.(clean|smudge|process)$/i.exec(key);
    if (filter && !done.has(`${filter[1]}.required`)) {
      done.add(`${filter[1]}.required`);
      flags.push("-c", `${filter[1]}.required=false`);
    }
  }
  return flags;
}

/** A character a line must not show as it is: a control, or one that turns or joins the text. */
const hidden = (/** @type {string} */ c) => {
  const n = c.codePointAt(0) ?? 0;
  return (
    n < 0x20 ||
    (n >= 0x7f && n <= 0x9f) ||
    (n >= 0x200b && n <= 0x200f) ||
    (n >= 0x202a && n <= 0x202e) ||
    (n >= 0x2066 && n <= 0x2069)
  );
};

/** One setting as a short plain line for the person: its name and the program, cut at 80. */
export function shown(/** @type {Setting} */ setting) {
  const value = [...setting.value].map((c) => (hidden(c) ? " " : c));
  return `${setting.key} = ${value.length > 80 ? `${value.slice(0, 79).join("")}…` : value.join("")}`;
}

/**
 * `trust` for the runner, asked with the desk's pick: running git without them is the first row,
 * the one Enter takes.
 * @param {import("./actions.js").Deps["pick"]} pick
 */
export const trustByPick =
  (pick) => async (/** @type {string} */ cwd, /** @type {Setting[]} */ programs) =>
    (await pick(`The git settings in ${cwd} start programs of their own. Let them run?`, [
      {
        id: "no",
        label: "Run git without them",
        detail: "Reading and changing the repository still work",
      },
      { id: "yes", label: "Trust this folder's settings", detail: programs.map(shown).join(" · ") },
    ]).catch(() => undefined)) === "yes";
