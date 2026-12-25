/**
 * desk.describe for a setting (describe-variable): the value in force, the layer that set it, every
 * layer that holds one (manifest default < init.yaml < profile < session, as `Settings` resolves
 * them; ADR 0017) and the values a layer holds that do not fit and are skipped.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import { fits, type Layer } from "../settings";
import { orList, wordsIn } from "./copy";
import {
  appLabel,
  appWithFolder,
  type Description,
  described,
  type Fact,
  type Facts,
  layerName,
  manifestFile,
} from "./words";

/** Lowest first, as they layer. */
const LAYERS: readonly Layer[] = ["init", "profile", "session"];

interface Held {
  layer: Layer;
  value: unknown;
  fits: boolean;
}

/** What each layer holds for `key`, lowest first, and whether it fits the declaration. */
export function held(key: string, f: Pick<Facts, "declared" | "layers">): Held[] {
  const declared = f.declared[key];
  return LAYERS.filter((layer) => key in f.layers[layer]).map((layer) => {
    const value = f.layers[layer][key];
    return { layer, value, fits: fits(declared, value) };
  });
}

/** The highest layer whose value for `key` fits, if any does. */
export function settingInForce(
  key: string,
  f: Pick<Facts, "declared" | "layers">,
): Held | undefined {
  return held(key, f)
    .reverse()
    .find((h) => h.fits);
}

const json = (value: unknown) => String(JSON.stringify(value));

/** "a string: system, light or dark", "an integer". */
function kindWords(setting: SettingContribution, f: Facts): string {
  const say = wordsIn(f);
  return setting.kind === "string" && setting.choices
    ? say("setting.choices", { choices: orList(setting.choices, f.language) })
    : say(`setting.${setting.kind}`);
}

/** Why a value is skipped: "not system, light or dark", "not an integer". */
function misfit(setting: SettingContribution | undefined, f: Facts): string {
  if (!setting) return "";
  const what =
    setting.kind === "string" && setting.choices
      ? orList(setting.choices, f.language)
      : kindWords(setting, f);
  return wordsIn(f)("setting.not", { what });
}

export function explainSetting(key: string, f: Facts): Description {
  const say = wordsIn(f);
  const declared = f.declared[key];
  const layers = held(key, f);
  if (!declared && layers.length === 0) throw new Error(say("setting.none", { key }));
  const inForce = settingInForce(key, f);
  const value = inForce ? inForce.value : declared?.default;
  const summary = inForce
    ? say("setting.set", { key, value: json(value), layer: layerName(inForce.layer, f) })
    : say("setting.default", { key, value: json(value) });
  const owner = declared?.owner;
  const lines: Fact[] = [
    {
      label: say("label.whatItIs"),
      value: declared
        ? say("setting.is", { kind: kindWords(declared, f) })
        : say("setting.undeclared"),
    },
  ];
  if (declared?.description)
    lines.push({ label: say("label.whatItDoes"), value: declared.description });
  if (owner) lines.push({ label: say("label.app"), value: appWithFolder(owner, f) });
  let layer = owner
    ? say("layer.manifestOf", { app: appLabel(owner, f) })
    : layerName("default", f);
  if (inForce?.layer === "init") layer = f.initFile ? `init.yaml, ${f.initFile}` : "init.yaml";
  else if (inForce) layer = layerName(inForce.layer, f);
  lines.push({ label: say("label.layer"), value: layer });
  const all = [
    ...(declared ? [`${layerName("default", f)} ${json(declared.default)}`] : []),
    ...layers.map((h) => {
      const value = `${layerName(h.layer, f)} ${json(h.value)}`;
      return h.fits ? value : say("layer.skipped", { value, why: misfit(declared, f) });
    }),
  ];
  lines.push({ label: say("label.layers"), value: all.join("; ") });
  if (owner && !owner.startsWith("desk."))
    lines.push({ label: say("label.note"), value: say("setting.note", { owner, key }) });
  lines.push({ label: say("label.whoMayChange"), value: say("who.change") });
  const file = inForce?.layer === "init" && f.initFile ? f.initFile : manifestFile(owner, f);
  if (file) lines.push({ label: say("label.file"), value: file });
  return described("setting", key, summary, lines, file);
}
