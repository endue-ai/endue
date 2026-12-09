// The sampling settings as the inspector shows them: each slider's range, step and the value the
// servers use when the chat leaves it unset, then the token limit and the seed.
import { numberField, section, slider } from "./controls.js";
import { iconButton } from "./dom.js";
import { t } from "./say.js";

/**
 * @typedef {import("./chat-types.js").Sampling} Sampling
 * @typedef {{ key: keyof Sampling, label: string, hint: string, min: number, max: number, step: number, fallback: number, digits?: number }} SliderSpec
 */

/** @type {SliderSpec[]} */
export const SLIDERS = [
  {
    key: "temperature",
    label: "sampling.temperature",
    hint: "sampling.temperature.hint",
    min: 0,
    max: 2,
    step: 0.05,
    fallback: 0.8,
  },
  {
    key: "topP",
    label: "sampling.topP",
    hint: "sampling.topP.hint",
    min: 0,
    max: 1,
    step: 0.01,
    fallback: 0.9,
  },
  {
    key: "topK",
    label: "sampling.topK",
    hint: "sampling.topK.hint",
    min: 1,
    max: 200,
    step: 1,
    fallback: 40,
    digits: 0,
  },
  {
    key: "minP",
    label: "sampling.minP",
    hint: "sampling.minP.hint",
    min: 0,
    max: 0.5,
    step: 0.01,
    fallback: 0.05,
  },
  {
    key: "repeatPenalty",
    label: "sampling.repeatPenalty",
    hint: "sampling.repeatPenalty.hint",
    min: 0.8,
    max: 2,
    step: 0.01,
    fallback: 1.1,
  },
];

/** @param {Sampling} p @param {(key: keyof Sampling, value: unknown) => void} setParam */
export function samplingSection(p, setParam) {
  return section(t("sampling.title"), "sliders", [
    ...SLIDERS.map((s) =>
      slider({
        ...s,
        label: t(s.label),
        hint: t(s.hint),
        value: /** @type {number | undefined} */ (p[s.key]),
        onChange: (v) => setParam(s.key, v),
      }),
    ),
    numberField({
      label: t("sampling.maxTokens"),
      hint: t("sampling.maxTokens.hint"),
      value: p.maxTokens,
      min: 1,
      max: 1_000_000,
      onChange: (v) => setParam("maxTokens", v),
    }),
    numberField({
      label: t("sampling.seed"),
      hint: t("sampling.seed.hint"),
      value: p.seed,
      placeholder: t("sampling.random"),
      extra: iconButton("refresh", t("sampling.newSeed"), () =>
        setParam("seed", Math.floor(Math.random() * 2 ** 31)),
      ),
      onChange: (v) => setParam("seed", v),
    }),
  ]);
}
