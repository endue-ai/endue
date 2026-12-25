/**
 * Work in a folder (ADR 0892, ADR 0893): its desk settings. `desk.eris.work-rules` are the person's
 * rules for the command lines Eris runs, one a line; `desk.eris.work-steps`, `-minutes` and
 * `-tokens` are how long one request may go on in a folder before she stops and says how far she
 * got. The core reads them as its own `eris.work-*`, written to it by `mirrorEris`
 * (policies/eris-approvals.ts). Agents change none of them (policies/settings-commands.ts): a rule
 * is a permission.
 */
import type { SettingContribution } from "@endue-ai/bridge";

export const WORK_RULES = "desk.eris.work-rules";
export const WORK_STEPS = "desk.eris.work-steps";
export const WORK_MINUTES = "desk.eris.work-minutes";
export const WORK_TOKENS = "desk.eris.work-tokens";
/** The same settings in the core, and what it reads for no value. */
export const CORE_WORK = {
  [WORK_RULES]: { key: "eris.work-rules", fallback: "" },
  [WORK_STEPS]: { key: "eris.work-steps", fallback: 200 },
  [WORK_MINUTES]: { key: "eris.work-minutes", fallback: 60 },
  [WORK_TOKENS]: { key: "eris.work-tokens", fallback: 0 },
} as const;
/** The choices Settings offers; init.yaml may name any number within the bounds. */
export const STEPS_CHOICES = [50, 100, 200, 400] as const;
export const MINUTES_CHOICES = [15, 30, 60, 120, 240] as const;
/** 0 is no limit. */
export const TOKENS_CHOICES = [0, 500_000, 1_000_000, 2_000_000, 5_000_000] as const;

export const WORK_SETTINGS: Record<string, SettingContribution> = {
  [WORK_RULES]: {
    kind: "string",
    default: "",
    description:
      'Your rules for the command lines Eris runs in a folder (ADR 0892), one a line or between ";": allow, ask or deny, then how a command begins ("allow npm test", "ask docker", "deny git push"). An allowed one runs without a question, outside the folder too, when every command of its line is allowed; one that asks waits for you each time; a denied one never runs, and deny wins over ask, which wins over allow. Only you change it: Eris cannot.',
  },
  [WORK_STEPS]: {
    kind: "integer",
    default: 200,
    minimum: 10,
    maximum: 1000,
    description:
      "How many steps one request may take in a folder (ADR 0893) before Eris stops and says what she has done and what is left. Outside a folder it is 50.",
  },
  [WORK_MINUTES]: {
    kind: "integer",
    default: 60,
    minimum: 5,
    maximum: 720,
    description:
      "How many minutes one request may go on in a folder (ADR 0893) before Eris stops and says what she has done and what is left. The time she waits for your answer does not count.",
  },
  [WORK_TOKENS]: {
    kind: "integer",
    default: 0,
    minimum: 0,
    maximum: 1_000_000_000,
    description:
      "How many tokens her brain may read and write for one request in a folder (ADR 0893) before Eris stops and says what she has done and what is left; 0 is no limit, and 10,000 the least one. A brain that does not say how many it used is held by the steps and the minutes alone.",
  },
};
