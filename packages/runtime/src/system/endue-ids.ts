/**
 * What the shell keeps of the person's endue AI agents and spaces (ADR 0129), without the shell:
 * the state, its views' names and endue.ai's own pages for each. The views are `endue-agent:<id>`
 * and `endue-space:<id>`; pages are built only on endue.ai's origin, from ids encoded as one path
 * segment.
 */
import type {
  StudioAgent,
  StudioAgentsFacetsResult,
  StudioConversation,
  StudioSpace,
  StudioSpacesGetResult,
} from "@endue-ai/bridge";

export const ENDUE_AGENT_VIEW = "endue-agent:";
export const SPACE_DIRECTORY_VIEW = "endue-spaces-directory";
export const NEW_SPACE_VIEW = "endue-new-space";
export const ENDUE_SPACE_VIEW = "endue-space:";

/** A read of one agent's facets or one space's detail. */
export type Read<T> =
  | { state: "loading" }
  | { state: "ready"; value: T }
  | { state: "failed"; why: string; signedOut: boolean };

export interface EndueState {
  /**
   * off: not signed in, or a host without studio.*, so the agent bar keeps the agent directory;
   * loading, ready, or offline when endue AI could not be read.
   */
  state: "off" | "loading" | "ready" | "offline";
  agents: StudioAgent[];
  /** The most recently active conversations: who works, and who waits for the person. */
  conversations: StudioConversation[];
  spaces: StudioSpace[];
  /** The agents' faces as data: URLs, by agent id (ADR 0232); an agent without one shows its initial. */
  pictures: Record<string, string>;
  facets: Record<string, Read<StudioAgentsFacetsResult>>;
  details: Record<string, Read<StudioSpacesGetResult>>;
  /** The agent and the space last chosen in the agent bar. */
  agent: string | null;
  space: string | null;
  /** The windows that show their back (Studio), by view; never kept across a relaunch. */
  flipped: string[];
  /**
   * The conversation each agent's window is asked to open on, by agent (ADR 0774): a row of Eris's
   * card names one; the window takes it, then the ask goes.
   */
  asked: Record<string, string>;
}

export function emptyEndue(): EndueState {
  return {
    state: "off",
    agents: [],
    conversations: [],
    spaces: [],
    pictures: {},
    facets: {},
    details: {},
    agent: null,
    space: null,
    flipped: [],
    asked: {},
  };
}

export type EnduePresence = "working" | "waiting" | "online" | "paused" | "offline";

/**
 * An agent's presence as the agent cards say it (ADR 0112): a disabled one is paused, an archived
 * one offline; an active one works while a conversation of it runs, waits while one waits for the
 * person, and is online otherwise.
 */
export function enduePresence(
  agent: Pick<StudioAgent, "id" | "status">,
  conversations: readonly Pick<StudioConversation, "agentId" | "activity">[],
): EnduePresence {
  if (agent.status === "inactive") return "paused";
  if (agent.status !== "active") return "offline";
  const own = conversations.filter((c) => c.agentId === agent.id);
  if (own.some((c) => c.activity === "active")) return "working";
  if (own.some((c) => c.activity === "waiting")) return "waiting";
  return "online";
}

const ORDER: EnduePresence[] = ["working", "waiting", "online", "paused", "offline"];

/** The agents the bar lists: not archived, working and waiting first, then as endue listed them. */
export function listedAgents(
  agents: readonly StudioAgent[],
  conversations: readonly Pick<StudioConversation, "agentId" | "activity">[],
): { agent: StudioAgent; presence: EnduePresence }[] {
  return agents
    .filter((agent) => agent.status === "active" || agent.status === "inactive")
    .map((agent) => ({ agent, presence: enduePresence(agent, conversations) }))
    .map((row, i) => ({ row, i }))
    .sort((a, b) => ORDER.indexOf(a.row.presence) - ORDER.indexOf(b.row.presence) || a.i - b.i)
    .map(({ row }) => row);
}

/** endue.ai, the only origin the shell opens pages on. */
export const WEB = "https://endue.ai";
/** An agent's Studio on endue.ai, and the agent's own page (its rooms). */
export const agentHome = (id: string) => `${WEB}/agents/${encodeURIComponent(id)}`;
export const agentPage = (id: string) => `${agentHome(id)}/studio`;
export const spacePage = (id: string) => `${WEB}/spaces/${encodeURIComponent(id)}`;
export const agentConversationPage = (agentId: string, conversationId: string) =>
  `${agentHome(agentId)}/conversations/${encodeURIComponent(conversationId)}`;
export const spaceConversationPage = (spaceId: string) => `${spacePage(spaceId)}/admin`;
/** An agent's routine on endue.ai, or its routines page, where one is made (ADR 0753). */
export const agentRoutinesPage = (agentId: string, routineId?: string) =>
  `${agentHome(agentId)}/routines${routineId ? `/${encodeURIComponent(routineId)}` : ""}`;

/** A face that may go into an image: a base64 data: URL of an image, as the core hands one over. */
export const facePicture = (picture: string | undefined) =>
  picture && /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(picture)
    ? picture
    : undefined;

/** A colour that may go into a style: #rrggbb only. */
export const hexColour = (colour: string | undefined) =>
  colour && /^#[0-9a-f]{6}$/i.test(colour) ? colour : undefined;
