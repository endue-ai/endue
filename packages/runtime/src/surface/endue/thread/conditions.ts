/**
 * A request's conditions in an endue AI agent's composer (ADR 0730), without a DOM: what endue.ai's
 * composer sets in its "⋯" panel (the model, where the agent works and on which device, what to
 * make, when the agent asks), the line of those that are not the default, and what a line carries.
 */
import type {
  StudioApprovalLevel,
  StudioDevice,
  StudioEnvironment,
  StudioOutputFormat,
} from "@endue-ai/bridge";
import type { StudioLine } from "../../../bridge/types";
import type { Lang } from "../../../shell/copy";
import { endueText } from "../copy";

export interface Conditions {
  /** The model chosen; none is the agent's default. */
  model?: string;
  environment: StudioEnvironment;
  /** The device chosen; none is endue AI's choice. */
  deviceId?: string;
  format?: StudioOutputFormat;
  approval: StudioApprovalLevel;
}

export const FORMATS: StudioOutputFormat[] = [
  "document",
  "presentation",
  "spreadsheet",
  "app",
  "word",
  "pdf",
];
export const LEVELS: StudioApprovalLevel[] = ["ask", "auto", "allowAll"];

export const plainConditions = (): Conditions => ({ environment: "workspace", approval: "auto" });

/** A model's short name, as Studio shows the chat model: anthropic/claude-sonnet-4.5 → claude-sonnet-4.5. */
export const shortModel = (model: string): string => model.split("/").at(-1) ?? model;

/** The devices of the environment's kind: computers for a computer, Chrome for Chrome. */
export function devicesFor(
  devices: StudioDevice[],
  environment: StudioEnvironment,
): StudioDevice[] {
  const kind = environment === "chrome" ? "chrome" : "computer";
  return devices.filter((d) => d.kind === kind);
}

type Key = Parameters<typeof endueText>[1];

const FORMAT_KEYS: Record<StudioOutputFormat, Key> = {
  document: "condFormatDocument",
  presentation: "condFormatPresentation",
  spreadsheet: "condFormatSpreadsheet",
  app: "condFormatApp",
  word: "condFormatWord",
  pdf: "condFormatPdf",
};
const LEVEL_KEYS: Record<StudioApprovalLevel, Key> = {
  ask: "condApprovalAsk",
  auto: "condApprovalAuto",
  allowAll: "condApprovalAllowAll",
};
const LEVEL_HINT_KEYS: Record<StudioApprovalLevel, Key> = {
  ask: "condApprovalAskHint",
  auto: "condApprovalAutoHint",
  allowAll: "condApprovalAllowAllHint",
};

export const formatKey = (f: StudioOutputFormat): Key => FORMAT_KEYS[f];
export const levelKey = (l: StudioApprovalLevel): Key => LEVEL_KEYS[l];
export const levelHintKey = (l: StudioApprovalLevel): Key => LEVEL_HINT_KEYS[l];

/** The conditions that are not the default, in a line, as endue.ai writes them: "Chrome · Slides · Ask every time". */
export function summary(lang: Lang, c: Conditions): string {
  const parts: string[] = [];
  if (c.environment === "chrome") parts.push(endueText(lang, "condChrome"));
  if (c.format) parts.push(endueText(lang, formatKey(c.format)));
  if (c.approval !== "auto") parts.push(endueText(lang, levelKey(c.approval)));
  return parts.join(" · ");
}

/**
 * What a line carries: the model when one was chosen among the agent's, Chrome when chosen (a
 * computer is endue AI's default), the device when one was chosen, the format when one was chosen,
 * and, for a new chat only, its approval level when it is not the default.
 */
export function lineConditions(
  c: Conditions,
  models: string[],
  fresh: boolean,
): Partial<StudioLine> {
  return {
    ...(c.model && models.includes(c.model) ? { model: c.model } : {}),
    ...(c.environment === "chrome" ? { environment: "chrome" as const } : {}),
    ...(c.deviceId ? { deviceId: c.deviceId } : {}),
    ...(c.format ? { outputFormat: c.format } : {}),
    ...(fresh && c.approval !== "auto" ? { approvalLevel: c.approval } : {}),
  };
}

/** A new chat keeps the conditions but "Allow all", which never carries over (endue.ai's rule). */
export const forNewChat = (c: Conditions): Conditions =>
  c.approval === "allowAll" ? { ...c, approval: "auto" } : c;
