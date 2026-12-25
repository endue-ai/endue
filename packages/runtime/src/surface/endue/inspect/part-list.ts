/**
 * What the window's Studio inspector knows of its parts (ADR 0742): each one's title, in endue.ai's
 * words, the parts that change row by row and so have no Save, the parts of how requests reach the
 * agent (ADR 0747), and the board's sections only endue.ai's pages show (ADR 0748).
 */
import type { ShellCtx } from "../../../shell/context";
import { type BoardKey, boardText } from "../board-copy";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { InspectPart } from "./inspect";

/** The parts titled in the endue windows' own words rather than the board's. */
const OWN_TITLES: Partial<Record<InspectPart, EndueKey>> = {
  connectors: "sideConnectors",
  artifacts: "shOutputsTitle",
  workspaces: "shWorkspaceTitle",
};

const TITLES: Record<Exclude<InspectPart, "connectors" | "artifacts" | "workspaces">, BoardKey> = {
  profile: "profile",
  prompt: "prompt",
  model: "model",
  settings: "settings",
  memory: "memory",
  trait: "traits",
  tools: "tools",
  skills: "skillsUnread",
  devices: "devicesTitle",
  knowledge: "knowledge",
  channel: "channelTitle",
  live: "liveTitle",
  api: "apiTitle",
  mcp: "mcpTitle",
  character: "character",
  wallpaper: "wallpaper",
};

/** The board's sections only endue.ai's pages show: they count billing and name the people who
 * talk to the agent, which the desk does not read (ADR 0748). */
export const ON_WEB = ["analytics", "relations"];

/** The parts of how requests reach the agent (ADR 0747). */
export const REACH: InspectPart[] = ["channel", "live", "api", "mcp"];

/** The parts that change row by row: they have no Save. */
export const ROWS: InspectPart[] = [
  "memory",
  "trait",
  "tools",
  "skills",
  "connectors",
  "devices",
  "knowledge",
  ...REACH,
  "character",
  "wallpaper",
  "artifacts",
  "workspaces",
];

export const partTitle = (ctx: ShellCtx, part: InspectPart): string => {
  const own = OWN_TITLES[part];
  if (own) return text(ctx, own);
  return boardText(ctx.store.get().lang, TITLES[part as keyof typeof TITLES]);
};
