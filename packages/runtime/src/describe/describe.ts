/**
 * desk.describe (RT-06; Emacs's describe-key, describe-function and describe-variable): what a key,
 * command, setting, app or grant is, in words: what it is, which app contributes it, which
 * layer set it, what it does, who may call it and its undo, in the facts' language. Plain data in,
 * plain data out, so it is tested without a DOM: `install.ts` gathers the facts and shows the
 * answer, and the CLI prints its text (ADR 0075).
 */
import { canonical, formatCombo } from "../input";
import { globMatch } from "../policy";
import {
  type Conflict,
  continuations,
  type Resolved,
  resolveBindings,
} from "../sequences/conflicts";
import { chordsOf } from "../sequences/parse";
import type { Reserved } from "../sequences/reserved";
import { doesText } from "../settings-ui/key-conflicts";
import { wordsIn } from "./copy";
import { explainApp, explainGrant } from "./grants";
import { explainSetting, settingInForce } from "./setting";
import {
  appLabel,
  appWithFolder,
  commandApp,
  type DescribeKind,
  type Description,
  described,
  type Fact,
  type Facts,
  layerName,
  manifestFile,
} from "./words";

export type { DescribeKind, Description, Facts } from "./words";
export { KINDS } from "./words";

/** Describe one thing; throws a sentence when there is no such thing. */
export function explain(kind: DescribeKind, name: string, f: Facts): Description {
  switch (kind) {
    case "key":
      return explainKey(name, f);
    case "command":
      return explainCommand(name, f);
    case "setting":
      return explainSetting(name, f);
    case "app":
      return explainApp(name, f);
    case "grant":
      return explainGrant(name, f);
  }
}

/** Who may run a command: the person always; callers by their cmd:invoke grants, when shown. */
export function whoMayCall(id: string, f: Facts): string {
  const say = wordsIn(f);
  const you = say("who.you");
  if (!f.grants) return `${you}; ${say("who.hidden", { asker: f.asker ?? say("asker") })}`;
  const covers = (pattern: string) => globMatch(pattern, id);
  const callers = f.grants
    .filter((g) => g.grant.permission.permission === "cmd:invoke")
    .filter((g) => (g.grant.permission as { ids: string[] }).ids.some(covers))
    .map((g) => g.caller);
  const unique = [...new Set(callers)].sort();
  return unique.length
    ? `${you}; ${say("who.callers", { callers: unique.join(", ") })}`
    : `${you}; ${say("who.nobody")}`;
}

/** The layer a binding comes from, in words, and the file behind it. */
function bindingLayer(owner: string, f: Facts): { long: string; short: string; file?: string } {
  const say = wordsIn(f);
  // The runtime's own keys (ADR 0055) come before every app's and have no manifest.
  if (owner === "desk") return { long: say("layer.coreDesk"), short: say("layer.core") };
  if (owner !== "person") {
    const file = manifestFile(owner, f);
    return {
      long: say("layer.manifestOf", { app: appLabel(owner, f) }),
      short: say("layer.manifestOf", { app: owner }),
      ...(file ? { file } : {}),
    };
  }
  const layer = settingInForce("desk.keys.bindings", f)?.layer ?? "session";
  const text = say("layer.yourKeys", { layer: layerName(layer, f) });
  const declaring = f.declared["desk.keys.bindings"]?.owner;
  const file = layer === "init" && f.initFile ? f.initFile : manifestFile(declaring, f);
  return { long: text, short: text, ...(file ? { file } : {}) };
}

/** Who keeps a chord, by `Reserved.by`; the name as it is when the catalog has none. */
const KEEPERS: Record<string, "by.macOS" | "by.windowsAndLinux" | "by.theDesk"> = {
  macOS: "by.macOS",
  "Windows and Linux": "by.windowsAndLinux",
  "the desk": "by.theDesk",
};

/** The chord the system or the desk keeps, what it does with it and who keeps it. */
function keptChord(reserved: Reserved, f: Facts) {
  const by = KEEPERS[reserved.by];
  return {
    by: by ? wordsIn(f)(by) : reserved.by,
    chord: formatCombo(reserved.chord, f.platform),
    does: doesText({ language: f.language ?? "en" }, reserved.does),
  };
}

/** The combo a binding is for on this platform (a binding's `mac` key replaces `key` on macOS). */
const comboOf = (binding: Facts["keys"][number], f: Facts) =>
  canonical(f.platform === "mac" && binding.mac ? binding.mac : binding.key, f.platform);

function explainKey(name: string, f: Facts): Description {
  const combo = canonical(name, f.platform);
  const chords = chordsOf(combo);
  const shown = formatCombo(combo, f.platform);
  const say = wordsIn(f);
  const what: Fact = {
    label: say("label.whatItIs"),
    value: say(chords.length > 1 ? "key.sequence" : "key.is", { shown, combo }),
  };
  // Keys are sequences resolved by precedence (ADR 0118): the one in force, else the last to lose.
  const { bindings, conflicts } = resolveBindings(f.keys, f.platform);
  const entries = f.keys.flatMap((binding, index) =>
    comboOf(binding, f) === combo ? [{ binding, index }] : [],
  );
  const at = bindings.find((b) => b.combo === combo)?.index ?? entries.at(-1)?.index;
  const last = at === undefined ? undefined : f.keys[at];
  const under = continuations(bindings, chords);
  const keyOf = (b: Resolved) =>
    `${formatCombo(b.combo, f.platform)} → ${b.command} (${bindingLayer(b.owner, f).short})`;
  const continues: Fact[] = under.length
    ? [{ label: say("label.continuesWith"), value: under.map(keyOf).join(", ") }]
    : [];
  if (!last || last.command === "") {
    if (under.length) {
      const prefix: Fact = { ...what, value: say("key.prefix", { shown, combo }) };
      const summary = say("key.prefixOf", { shown, count: under.length });
      return described("key", combo, summary, [prefix, ...continues]);
    }
    const lines = last
      ? [what, { label: say("label.layer"), value: bindingLayer(last.owner, f).long }]
      : [what];
    return described("key", combo, say("key.unbound", { shown }), lines);
  }
  const mine = (c: Conflict) => c.binding.index === at;
  const lost = conflicts.find((c) => mine(c) && !c.bound && c.kind !== "duplicate");
  const command = f.commands.find((c) => c.id === last.command);
  const runs = { shown, command: last.command };
  let summary = say(command ? "key.runs" : "key.runsAbsent", runs);
  if (lost?.by)
    summary = say("key.shadowed", { ...runs, other: formatCombo(lost.by.combo, f.platform) });
  if (lost?.reserved) summary = say("key.never", { ...runs, ...keptChord(lost.reserved, f) });
  const lines: Fact[] = [what];
  if (command)
    lines.push({ label: say("label.whatItDoes"), value: command.description ?? command.title });
  const owner = commandApp(last.command, command?.provider, f);
  if (owner) lines.push({ label: say("label.app"), value: appWithFolder(owner, f) });
  const layer = bindingLayer(last.owner, f);
  lines.push({ label: say("label.layer"), value: layer.long });
  const earlier = entries.filter(({ binding, index }) => index !== at && binding.command !== "");
  if (earlier.length) {
    const replaced = earlier.map(
      ({ binding: b }) => `${b.command} (${bindingLayer(b.owner, f).short})`,
    );
    lines.push({ label: say("label.replaces"), value: replaced.join(", ") });
  }
  if (lost?.by) lines.push({ label: say("label.shadowedBy"), value: keyOf(lost.by) });
  const shadows = conflicts.filter((c) => c.kind === "shadowed" && c.by?.index === at);
  if (shadows.length)
    lines.push({
      label: say("label.shadows"),
      value: shadows.map((c) => keyOf(c.binding)).join(", "),
    });
  lines.push(...continues);
  const held = conflicts.find((c) => mine(c) && c.kind === "reserved" && c.bound)?.reserved;
  if (held)
    lines.push({ label: say("label.reserved"), value: say("key.held", keptChord(held, f)) });
  if (command) lines.push({ label: say("label.whoMayCall"), value: whoMayCall(last.command, f) });
  if (layer.file) lines.push({ label: say("label.file"), value: layer.file });
  return described("key", combo, summary, lines, layer.file);
}

function explainCommand(id: string, f: Facts): Description {
  const say = wordsIn(f);
  const command = f.commands.find((c) => c.id === id);
  if (!command) throw new Error(say("command.none", { id }));
  const owner = commandApp(id, command.provider, f);
  const summary = owner
    ? say("command.ofApp", { id, app: appLabel(owner, f) })
    : say("command.ofDesk", { id });
  let what = say("command.by", { provider: String(command.provider) });
  if (command.provider === "desk")
    what = owner ? say("command.whileOn", { app: owner }) : say("command.byDesk");
  const lines: Fact[] = [
    { label: say("label.whatItIs"), value: what },
    { label: say("label.whatItDoes"), value: command.description ?? command.title },
  ];
  if (command.undo) lines.push({ label: say("label.undo"), value: command.undo });
  if (owner) lines.push({ label: say("label.app"), value: appWithFolder(owner, f) });
  // The bindings in force, sequences resolved by precedence (ADR 0118), in layer order.
  const inForce = new Set(resolveBindings(f.keys, f.platform).bindings.map((b) => b.index));
  const keys = f.keys
    .map((binding, i) => ({ binding, combo: comboOf(binding, f), i }))
    .filter(({ i }) => inForce.has(i))
    .filter(({ binding }) => binding.command === id)
    .map(({ binding, combo }) => {
      const layer = bindingLayer(binding.owner, f).short;
      return `${formatCombo(combo, f.platform)} (${layer})`;
    });
  if (keys.length) lines.push({ label: say("label.keys"), value: keys.join(", ") });
  lines.push({ label: say("label.whoMayCall"), value: whoMayCall(id, f) });
  const file = manifestFile(owner, f);
  if (file) lines.push({ label: say("label.file"), value: file });
  return described("command", id, summary, lines, file);
}
