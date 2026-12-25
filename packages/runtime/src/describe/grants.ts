/**
 * desk.describe for an app (what it is, its folder, what it contributes and the grants it holds)
 * and for a grant: by its id, or every grant of a caller or of a permission. Grants come only when
 * the asker may list them itself (`Facts.grants`).
 */
import type { AppKind, CallerGrant } from "@endue-ai/bridge";
import { type DescribeKey, wordsIn } from "./copy";
import {
  app,
  appLabel,
  callerLabel,
  commandApp,
  type Description,
  described,
  durationWords,
  type Fact,
  type Facts,
  manifestFile,
  permissionWords,
  scopeText,
} from "./words";

const KINDS: Record<AppKind, DescribeKey> = {
  ui: "app.kind.ui",
  logic: "app.kind.logic",
  tool: "app.kind.tool",
  policy: "app.kind.policy",
  library: "app.kind.library",
  connector: "app.kind.connector",
  view: "app.kind.view",
  theme: "app.kind.theme",
  native: "app.kind.native",
  pack: "app.kind.pack",
  "design-system": "app.kind.designSystem",
};

const askerOf = (f: Facts) => f.asker ?? wordsIn(f)("asker");
const grantWords = (g: CallerGrant, f: Facts) =>
  `${permissionWords(g.grant.permission, f.language)}, ${durationWords(g.grant, f.language)}`;

export function explainApp(id: string, f: Facts): Description {
  const say = wordsIn(f);
  const info = app(id, f);
  if (!info) throw new Error(say("app.none", { id }));
  const manifest = info.manifest;
  const kind = say(manifest?.kind ? (KINDS[manifest.kind] ?? "app.kind.app") : "app.kind.app");
  const state = info.status === "failed" ? "failed" : info.enabled ? "on" : "off";
  const facts: string[] = [say("app.version", { version: manifest?.version ?? "?" })];
  if (info.builtIn) facts.push(say("app.builtIn"));
  if (manifest?.autoload) facts.push(say("app.autoload"));
  const lines: Fact[] = [
    { label: say("label.whatItIs"), value: say("app.is", { kind, facts: facts.join(", ") }) },
  ];
  if (info.error) lines.push({ label: say("label.whyFailed"), value: info.error });
  if (manifest?.description)
    lines.push({ label: say("label.whatItDoes"), value: manifest.description });
  if (info.folder) lines.push({ label: say("label.folder"), value: info.folder });
  const commands = f.commands
    .filter((c) => commandApp(c.id, c.provider, f) === id)
    .map((c) => c.id)
    .sort();
  if (commands.length) lines.push({ label: say("label.commands"), value: commands.join(", ") });
  const keys = f.keys.filter((k) => k.owner === id && k.command !== "");
  if (keys.length) {
    const value = keys.map((k) => `${k.key} ${k.command}`).join(", ");
    lines.push({ label: say("label.keys"), value });
  }
  const settings = new Set([
    ...Object.entries(f.declared)
      .filter(([, setting]) => setting.owner === id)
      .map(([key]) => key),
    ...Object.keys(manifest?.contributes?.settings ?? {}),
  ]);
  if (settings.size)
    lines.push({ label: say("label.settings"), value: [...settings].sort().join(", ") });
  let grants = say("hidden", { asker: askerOf(f) });
  if (f.grants) {
    const held = f.grants.filter((g) => g.caller === id);
    grants = held.length
      ? held.map((g) => `${g.grant.grantId} ${grantWords(g, f)}`).join("; ")
      : say("app.noGrants");
  }
  lines.push({ label: say("label.grants"), value: grants });
  const file = manifestFile(id, f);
  if (file) lines.push({ label: say("label.file"), value: file });
  return described("app", id, say(`app.${state}`, { app: appLabel(id, f), kind }), lines, file);
}

/** "always, kept in the desk's grant file; granted …". */
function duration(grant: CallerGrant["grant"], f: Facts): string {
  const say = wordsIn(f);
  const kept =
    grant.duration === "session" ? "duration.session" : (`kept.${grant.duration}` as const);
  const ends = grant.expiresAt ? [say("kept.ends", { at: grant.expiresAt })] : [];
  return [say(kept), say("kept.granted", { at: grant.grantedAt }), ...ends].join("; ");
}

export function explainGrant(name: string, f: Facts): Description {
  const say = wordsIn(f);
  if (!f.grants) throw new Error(say("grant.hidden", { asker: askerOf(f) }));
  const one = f.grants.find((g) => g.grant.grantId === name);
  if (one) {
    const { grant, caller } = one;
    const scope = scopeText(grant.permission, f.language);
    const permission = `${grant.permission.permission}${scope ? ` (${scope})` : ""}`;
    const summary = say("grant.lets", { grant: name, caller, words: grantWords(one, f) });
    return described("grant", name, summary, [
      { label: say("label.whatItIs"), value: say("grant.is", { permission }) },
      { label: say("label.holder"), value: callerLabel(caller, f) },
      { label: say("label.duration"), value: duration(grant, f) },
      { label: say("label.takeBack"), value: `desk perm revoke ${name}` },
    ]);
  }
  const ofCaller = f.grants.filter((g) => g.caller === name);
  if (ofCaller.length) {
    const lines = ofCaller.map((g) => ({ label: g.grant.grantId, value: grantWords(g, f) }));
    const caller = callerLabel(name, f);
    return described("grant", name, say("grant.holds", { caller, count: ofCaller.length }), lines);
  }
  const ofPermission = f.grants.filter((g) => g.grant.permission.permission === name);
  if (ofPermission.length) {
    const lines = ofPermission.map((g) => ({
      label: g.grant.grantId,
      value: `${g.caller}, ${grantWords(g, f)}`,
    }));
    const callers = ofPermission.map((g) => g.caller).join(", ");
    const held = { count: ofPermission.length, permission: name, callers };
    return described("grant", name, say("grant.held", held), lines);
  }
  throw new Error(say("grant.none", { name }));
}
