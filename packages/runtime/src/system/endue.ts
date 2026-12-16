/**
 * The person's endue AI agents and spaces in the shell (ADR 0129). Signed in, the agent bar lists
 * them from studio.* instead of the agent directory (specs/brain/v0, which endue AI does not
 * serve); choosing one opens its window, a card that turns over to show Studio. Signed out, or on a
 * host without studio.*, the state is off and the agent bar keeps the directory. Signing in or out
 * reads again.
 */
import type { StudioAgent } from "@endue-ai/bridge";
import type { Ctx } from "../shell/actions";
import { openView } from "../shell/windows";
import {
  ENDUE_AGENT_VIEW,
  ENDUE_SPACE_VIEW,
  type EndueState,
  emptyEndue,
  facePicture,
  type Read,
  WEB,
} from "./endue-ids";

export * from "./endue-ids";

/** Reads started per desk, so an older answer never overwrites a newer one. */
const generations = new WeakMap<object, number>();

const set = (ctx: Ctx, change: (e: EndueState) => Partial<EndueState>) =>
  ctx.store.set((s) => ({ endue: { ...s.endue, ...change(s.endue) } }));

/** Why a read failed, and whether it was for being signed out. */
function failed(error: unknown): Extract<Read<never>, { state: "failed" }> {
  const code = (error as { code?: unknown } | null)?.code;
  const why = error instanceof Error ? error.message : String(error);
  return { state: "failed", why, signedOut: code === "signed_out" };
}

/** Read the agents, the spaces and the conversations again; off unless the desk is signed in. */
export async function loadEndue(ctx: Ctx): Promise<void> {
  const { studio, account } = ctx.bridge;
  const current = (generations.get(ctx.store) ?? 0) + 1;
  generations.set(ctx.store, current);
  const latest = () => generations.get(ctx.store) === current;
  const signedIn =
    studio && account
      ? await account.status().then(
          (status) => status.state === "signed-in",
          () => false,
        )
      : false;
  if (!latest()) return;
  if (!studio || !signedIn) {
    ctx.store.set({ endue: emptyEndue() });
    return;
  }
  set(ctx, (e) => ({ state: e.state === "ready" ? "ready" : "loading" }));
  try {
    const [agents, spaces, conversations] = await Promise.all([
      studio.agents(),
      studio.spaces(),
      // Presence only: the agents and spaces show without it.
      studio.conversations().catch(() => []),
    ]);
    if (!latest()) return;
    set(ctx, () => ({ state: "ready", agents, spaces, conversations }));
    void readPictures(ctx, latest);
  } catch {
    if (latest()) set(ctx, () => ({ state: "offline" }));
  }
}

/** Faces read side by side: the bar fills in without a burst of calls. */
const SIDE_BY_SIDE = 4;

/**
 * Read the faces of the agents the bar lists (ADR 0232), a few at a time, each kept as it comes.
 * The core remembers a picture by its address, so reading again costs one call an agent. An agent
 * endue AI has no readable picture for shows its initial; `latest` stops a read an account change
 * has overtaken.
 */
export async function readPictures(ctx: Ctx, latest: () => boolean = () => true): Promise<void> {
  const studio = ctx.bridge.studio;
  if (!studio?.picture) return;
  const picture = (agentId: string) => studio.picture?.(agentId) ?? Promise.reject();
  const waiting = ctx.store
    .get()
    .endue.agents.filter((a) => a.status === "active" || a.status === "inactive")
    .map((a) => a.id);
  const next = async (): Promise<void> => {
    for (let id = waiting.shift(); id && latest(); id = waiting.shift()) {
      const agentId = id;
      // An answer without a picture clears the face; a call that failed keeps the one in sight.
      const got = await picture(agentId).then(
        (answer) => ({ face: facePicture(answer.picture) }),
        () => undefined,
      );
      if (!latest()) return;
      if (!got || got.face === ctx.store.get().endue.pictures[agentId]) continue;
      set(ctx, (e) => {
        const { [agentId]: _gone, ...rest } = e.pictures;
        return { pictures: got.face ? { ...rest, [agentId]: got.face } : rest };
      });
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, next));
}

/** Read again whenever the desk signs in or out. Returns the unsubscribe. */
export function watchEndue(ctx: Ctx): () => void {
  const { account, studio } = ctx.bridge;
  if (!account || !studio) return () => undefined;
  let last: string | undefined;
  return account.onChange((status) => {
    if (status.state === "signing-in" || status.state === last) return;
    last = status.state;
    void loadEndue(ctx);
  });
}

/** Read one agent's facets, unless a read is under way or done; `again` reads anyway. */
export async function readFacets(ctx: Ctx, id: string, again = false): Promise<void> {
  const studio = ctx.bridge.studio;
  const known = ctx.store.get().endue.facets[id];
  if (!studio || (!again && known && known.state !== "failed")) return;
  set(ctx, (e) => ({ facets: { ...e.facets, [id]: { state: "loading" } } }));
  const read: Read<Awaited<ReturnType<typeof studio.facets>>> = await studio
    .facets(id)
    .then((value) => ({ state: "ready", value }), failed);
  set(ctx, (e) => ({ facets: { ...e.facets, [id]: read } }));
}

/**
 * The agent as a change left it (ADR 0742): it takes its place in the list, and its facets are read
 * again without the board going back to reading.
 */
export async function keepAgent(ctx: Ctx, id: string, agent?: StudioAgent): Promise<void> {
  if (agent) set(ctx, (e) => ({ agents: e.agents.map((a) => (a.id === id ? agent : a)) }));
  const value = await ctx.bridge.studio?.facets(id).catch(() => undefined);
  if (value) set(ctx, (e) => ({ facets: { ...e.facets, [id]: { state: "ready", value } } }));
}

/** A deleted agent leaves the list (ADR 0742). */
export function dropAgent(ctx: Ctx, id: string): void {
  set(ctx, (e) => ({ agents: e.agents.filter((a) => a.id !== id) }));
}

/** Read what one space is doing, unless a read is under way or done; `again` reads anyway. */
export async function readSpace(ctx: Ctx, id: string, again = false): Promise<void> {
  const studio = ctx.bridge.studio;
  const known = ctx.store.get().endue.details[id];
  if (!studio || (!again && known && known.state !== "failed")) return;
  set(ctx, (e) => ({ details: { ...e.details, [id]: { state: "loading" } } }));
  const read: Read<Awaited<ReturnType<typeof studio.space>>> = await studio
    .space(id)
    .then((value) => ({ state: "ready", value }), failed);
  set(ctx, (e) => ({ details: { ...e.details, [id]: read } }));
}

/**
 * Choose an agent: its window comes to the middle of the desk, its card to the front. With
 * `conversation` it opens on that conversation, on its Home (ADR 0774).
 */
export function openEndueAgent(ctx: Ctx, id: string, conversation?: string): void {
  const view = `${ENDUE_AGENT_VIEW}${id}`;
  ctx.store.set((s) => ({ popover: null, endue: { ...s.endue, agent: id } }));
  if (conversation) {
    set(ctx, (e) => ({
      asked: { ...e.asked, [id]: conversation },
      flipped: e.flipped.filter((v) => v !== view),
    }));
  }
  openView(ctx, view);
  void readFacets(ctx, id);
}

/** Choose a space: its window comes to the middle of the desk. */
export function openEndueSpace(ctx: Ctx, id: string): void {
  ctx.store.set((s) => ({ popover: null, endue: { ...s.endue, space: id } }));
  openView(ctx, `${ENDUE_SPACE_VIEW}${id}`);
  void readSpace(ctx, id);
}

/** Turn a window's card over: to Studio, or back to the card. */
export function flipCard(ctx: Ctx, view: string, toBack?: boolean): void {
  set(ctx, (e) => {
    const back = toBack ?? !e.flipped.includes(view);
    const rest = e.flipped.filter((v) => v !== view);
    return { flipped: back ? [...rest, view] : rest };
  });
}

/** endue.live, where an agent public on Live is talked to (ADR 0747). */
export const LIVE = "https://endue.live";
/** An agent's page on endue.live. */
export const livePage = (slug: string) => `${LIVE}/@${encodeURIComponent(slug)}`;

/**
 * Open one of endue.ai's or endue.live's pages in the system browser; nothing else is ever opened.
 * The shell's links go through `openPage` (`endue-open.ts`), which shows them in the desk first.
 */
export function openOnWeb(ctx: Ctx, url: string): Promise<void> {
  if (!url.startsWith(`${WEB}/`) && !url.startsWith(`${LIVE}/`))
    return Promise.reject(new Error(`not an endue.ai or endue.live page: ${url}`));
  return ctx.bridge.studio?.open(url) ?? Promise.resolve();
}
