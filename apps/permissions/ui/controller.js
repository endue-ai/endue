// The permissions app without its DOM: it is the prompter, answering perm.prompt and an agent's
// perm.approval (ADR 0078) one card at a time in front of everything (`overlay.js`), and it lists
// every caller's grants and this session's refusals. It only talks to the bridge, its surface and a
// view, so the SDK's test host runs it with a recording view.
import { approvalModel } from "./approval.js";
import { createApprove } from "./approve.js";
import { cardsOf, codeOf, idOf, pendingCards, sameCard } from "./cards.js";
import { connectionReview } from "./connection-review.js";
import { describeCaller } from "./describe.js";
import { createEnds } from "./ends.js";
import { createGrantActions } from "./grants.js";
import { answerSaid, grantList, LASTING, parentOffer, promptModel, sheetModel } from "./model.js";
import { createOverlay } from "./overlay.js";
import { createRefusals, refusalItems } from "./refusals.js";
import { createReview } from "./review.js";
import { createSheet } from "./together.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").CallerGrant} CallerGrant
 * @typedef {import("@endue-ai/bridge").GrantDuration} GrantDuration
 * @typedef {import("@endue-ai/bridge").PermPromptData} PermPromptData
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {import("./model.js").GrantList} GrantList
 * @typedef {import("./model.js").PromptModel} PromptModel
 * @typedef {import("./approval.js").CardModel} CardModel
 * @typedef {import("./refusals.js").RefusalItem} RefusalItem
 * @typedef {{ grants(list: GrantList): void, refusals(items: RefusalItem[]): void,
 *   sheet(open: boolean): void, prompt(model: PromptModel | null): void,
 *   approval(model: CardModel | null): void, status(text: string, act?: { label: string, run(): void }): void }} View
 * @typedef {"once" | "always" | "parent" | "refuse" | "task" | "app" | "deny" | "list" | "allow"} Choice
 * @typedef {{ kind: "prompt", data: PermPromptData } | { kind: "approval", data: PermApprovalData }} Card
 * @typedef {Pick<AppContext["surface"], "show" | "hide">} Surface
 * @typedef {Pick<AppContext["state"], "get" | "set">} State
 */

const MANAGE = { permission: "perm:manage" };
const APPS = { permission: "app:manage" };
const CHANGES = { permission: "events:subscribe", names: ["perm.changed", "log.entry"] };
/** How many answered cards are remembered, so one delivered again is not asked twice. */
const SETTLED = 256;

const NO_SURFACE = { show() {}, hide() {} };

/**
 * @param {Pick<AppContext, "bridge" | "messages"> & { surface?: Surface, state?: State }} ctx
 * @param {View} view
 * @param {{ cards?: () => boolean, now?: () => number }} [options] whether an agent's approval
 *   gets a card (Eris asks it in words otherwise, ADR 0621, `asked.js`); the clock a sheet's rows
 *   are fixed by (`together.js`)
 */
export function createPermissions(
  { bridge, surface = NO_SURFACE, state, messages },
  view,
  { cards = () => true, now = () => performance.now() } = {},
) {
  const { t, language } = messages;
  /** @type {AppInfo[]} */
  let apps = [];
  /** The latest perm.list answer, null before the first one. @type {CallerGrant[] | null} */
  let grants = null;
  /** Waiting cards in arrival order. The first is on screen. @type {Card[]} */
  const queue = [];
  /** The cards answered, by kind and id, oldest first: a copy delivered again is not shown. */
  const settled = new Set();
  // What the page kept before it loaded again (a renderer that died, a reload): the refusals, and
  // the cards still waiting, which nobody else will ever show.
  const saved = /** @type {{ refused?: unknown, cards?: unknown } | undefined} */ (state?.get());
  const refusals = createRefusals(saved?.refused);
  const overlay = createOverlay(surface, view, () => queue.length);
  const reviewing = createReview();
  /** The requests one sheet asks together (ADR 0998), and the sheet as it was last shown. */
  const sheet = createSheet(now);
  /** @type {PermPromptData[]} */
  let shownRows = [];
  let answering = false;
  let listing = 0;

  const showGrants = () => {
    if (grants) view.grants(grantList(grants, apps, t));
  };
  const showRefusals = () => view.refusals(refusalItems(refusals.all(), apps, t));
  const keep = () => {
    state?.set({ refused: refusals.all(), cards: queue });
    showRefusals();
  };
  /** @param {Card} card @param {number} waiting @returns {PromptModel | CardModel} */
  const modelOf = (card, waiting) => {
    if (card.kind === "prompt")
      return card === queue[0] ? promptView(card.data) : promptModel(card.data, apps, waiting, t);
    const same = card === queue[0] ? reviewing.same(queue) : [];
    return approvalModel(card.data, apps, waiting, t, language(), ends.of(card.data), same);
  };
  const ends = createEnds(bridge, () => queue.length > 0 && showPrompt());
  const settle = (/** @type {Card} */ card) => {
    settled.add(`${card.kind}:${idOf(card)}`);
    if (settled.size > SETTLED) settled.delete(settled.values().next().value);
  };
  const reviewOf = (/** @type {PermPromptData} */ front) =>
    connectionReview(
      front,
      queue.flatMap((c) => (c.kind === "prompt" ? [c.data] : [])),
      apps,
    );

  /**
   * The front prompt as it is asked: on one sheet with the caller's other plain requests that came
   * beside it (together.js), with the other half of a connection it reviews, or alone.
   * @param {PermPromptData} front
   */
  const promptView = (front) => {
    const prompts = queue.flatMap((c) => (c.kind === "prompt" ? [c.data] : []));
    const review = reviewOf(front);
    shownRows = review ? [] : sheet.rows(front, prompts, t);
    if (shownRows.length)
      return sheetModel(shownRows, apps, queue.length - shownRows.length, sheet.on, t);
    return promptModel(front, apps, queue.length - 1 - (review?.other.length ?? 0), t, review);
  };

  /** The card in front, in the dialog it belongs to; the other dialog closes first. */
  const showPrompt = () => {
    const [front] = queue;
    const waiting = queue.length - 1;
    if (front?.kind === "prompt") {
      view.approval(null);
      view.prompt(promptView(front.data));
    } else {
      view.prompt(null);
      view.approval(front ? /** @type {CardModel} */ (modelOf(front, waiting)) : null);
    }
  };

  /** Show what is on screen again with fresh app names. */
  const showNames = () => {
    showGrants();
    showRefusals();
    if (queue.length > 0) showPrompt();
  };

  /** Names and kinds of installed apps; without app:manage the ids stand in. */
  const loadApps = async () => {
    try {
      ({ apps } = await bridge.call("app.list", { scope: APPS }));
    } catch {
      apps = [];
    }
  };

  const refresh = async () => {
    const mine = ++listing;
    try {
      const result = await bridge.call("perm.list", { scope: MANAGE });
      // A newer listing may have answered first; the latest call wins.
      if (mine !== listing) return;
      grants = result.grants;
      showGrants();
      if (refusals.prune(grants)) keep();
    } catch (error) {
      if (mine === listing) view.status(t("status.listFailed", { code: codeOf(error) }));
    }
  };

  /** Other callers' perm.changed and the perm log reach only subscribers (ADR 0505). */
  const subscribe = () =>
    bridge.call("events.subscribe", { names: CHANGES.names, scope: CHANGES }).catch(() => {});

  /** @param {Card} card */
  const enqueue = (card) => {
    if (card.kind === "approval" && !cards()) return;
    const id = idOf(card);
    if (settled.has(`${card.kind}:${id}`)) return;
    if (queue.some((c) => sameCard(c, card))) return;
    queue.push(card);
    keep();
    overlay.raise();
    showPrompt();
  };

  /**
   * The card in front is done with: the next one shows, or the overlay goes. The live region says
   * what happened and, when another card follows, what it is.
   * @param {string} said
   */
  const moveOn = (said) => {
    const [next] = queue;
    keep();
    showPrompt();
    if (!next) overlay.lower();
    const title = next ? modelOf(next, 0).title : "";
    const text = !title
      ? said
      : said
        ? t("status.saidNext", { said, title })
        : t("status.next", { title });
    if (text) view.status(text);
  };

  /**
   * A card that stopped waiting without this page's answer (`perm.settled`): another prompter
   * answered it or its caller went. It leaves the queue, and one on screen gives way
   * to the next. The card this page is answering leaves with its own answer.
   * @param {import("@endue-ai/bridge").PermSettledData} gone
   */
  const settledElsewhere = ({ kind, id }) => {
    const at = queue.findIndex((c) => c.kind === kind && idOf(c) === id);
    if (at < 0 || (at === 0 && answering)) return;
    const [card] = queue.splice(at, 1);
    settle(card);
    if (at === 0) moveOn("");
    else {
      keep();
      showPrompt();
    }
  };

  const { revoke, allow } = createGrantActions({
    bridge,
    t,
    view,
    refresh: () => refresh(),
    keep,
    refusals,
    grants: () => grants,
    apps: () => apps,
  });

  /**
   * Answer the prompt on screen: "always" allows it until the person revokes it, "parent" allows the
   * parent folder the core offered instead, as long. On a sheet "always" allows the rows left on
   * and refuses the ones switched off, and "refuse" refuses them all. Any failure (decided,
   * withdrawn or refused) still moves on, so the overlay never traps the person. A refusal is
   * listed, to be taken back.
   * @param {PermPromptData} prompt
   * @param {Choice} choice
   */
  const answerPrompt = async (prompt, choice) => {
    // The sheet as the person saw it: what left the queue since is answered already.
    const rows = shownRows.filter((row) =>
      queue.some((c) => c.kind === "prompt" && c.data === row),
    );
    const parent = choice === "parent" && !rows.length ? parentOffer(prompt, t) : null;
    if (choice === "parent" ? !parent : choice !== "refuse" && choice !== "always") return;
    const prompts = rows.length ? rows : [prompt, ...(reviewOf(prompt)?.other ?? [])];
    const allowed = (/** @type {PermPromptData} */ part) =>
      choice !== "refuse" && (!rows.length || sheet.on(part.promptId));
    // With every row off the sheet has nothing to allow: its Allow is not there to press.
    if (choice === "always" && !prompts.some(allowed)) return;
    answering = true;
    const duration = LASTING;
    const { name } = describeCaller(prompt.caller, apps, t);
    const results = await Promise.allSettled(
      prompts.map(async (part) => {
        const granted = allowed(part);
        await bridge.call("perm.answer", {
          promptId: part.promptId,
          granted,
          ...(granted ? { duration } : {}),
          ...(parent ? { parent: true } : {}),
          scope: MANAGE,
        });
        // An app's review is shown again from Settings › Apps, not taken back here (ADR 0949).
        if (!granted && !part.review) {
          const { caller, permission, duration: asked } = part;
          refusals.add({ caller, permission, duration: asked });
          keep();
        }
      }),
    );
    const failed = results.find((result) => result.status === "rejected");
    const said = failed
      ? t("status.answerFailed", { name, code: codeOf(failed.reason) })
      : answerSaid(name, prompts, allowed, rows.length > 0, parent?.folder, t);
    answering = false;
    for (const part of prompts) {
      const at = queue.findIndex((c) => c.kind === "prompt" && idOf(c) === part.promptId);
      if (at >= 0) settle(queue.splice(at, 1)[0]);
    }
    // The dialog stays open for the next card; the live region says that it changed.
    moveOn(said);
  };

  const { approve, approveList } = createApprove({
    bridge,
    t,
    apps: () => apps,
    queue,
    reviewing,
    settle,
    moveOn,
    busy: (on) => {
      answering = on;
    },
  });

  /** Answer the card on screen with the person's choice. @param {Choice} choice */
  const answer = async (choice) => {
    const [front] = queue;
    if (!front || answering) return;
    if (front.kind === "prompt") return answerPrompt(front.data, choice);
    if (choice === "list") return approveList();
    return approve(front.data, choice);
  };

  /** Switch a row of the sheet on screen on or off: its Allow says how many are left. */
  const turn = (/** @type {string} */ promptId, /** @type {boolean} */ on) => {
    if (answering || !sheet.toggle(promptId, on)) return;
    showPrompt();
  };

  /** Show approval `id`'s card in front, with the others of its kind unless `alone`. */
  const review = (/** @type {string} */ id, alone = false) => {
    if (answering || !reviewing.bring(queue, id, alone)) return false;
    keep();
    overlay.raise();
    showPrompt();
    return true;
  };

  /**
   * Keys the app handles wherever focus is in its page. Returns whether the key was used.
   * Escape refuses or denies the question in front, else closes the list.
   * @param {string} key
   */
  const key = (key) => {
    if (key !== "Escape") return false;
    const [front] = queue;
    if (!front) overlay.close();
    else void answer(front.kind === "prompt" ? "refuse" : "deny");
    return true;
  };

  /** A press beside the list closes it; beside a card it does nothing, the card waits. */
  const dismiss = () => {
    if (queue.length === 0) overlay.close();
  };

  const before = cardsOf(saved?.cards);
  for (const card of before) enqueue(card);
  /** What was asked before this page listened: its event came too early to be heard. */
  const catchUp = async () => {
    const answer = await bridge.call("perm.pending", { scope: MANAGE }).catch(() => null);
    if (!answer) return;
    const now = pendingCards(answer);
    for (const card of now) enqueue(card);
    for (const card of before)
      if (!now.some((c) => sameCard(c, card)))
        settledElsewhere({ kind: card.kind, id: idOf(card) });
  };

  bridge.onEvent((event) => {
    if (event.event === "perm.changed") void refresh();
    else if (event.event === "perm.prompt") enqueue({ kind: "prompt", data: event.data });
    else if (event.event === "perm.approval") enqueue({ kind: "approval", data: event.data });
    else if (event.event === "perm.settled") settledElsewhere(event.data);
    else if (event.event === "app.changed") void loadApps().then(showNames);
    else if (event.event === "log.entry" && refusals.hear(event.data)) keep();
  });

  const ready = (async () => {
    await Promise.all([loadApps(), subscribe(), catchUp()]);
    showNames();
    await refresh();
  })();

  const { opened, hidden, close: closeList } = overlay;
  return {
    ready,
    revoke,
    allow,
    answer,
    turn,
    review,
    key,
    opened,
    hidden,
    close: closeList,
    dismiss,
    /** The language changed: everything on screen is worded again. */
    speak: showNames,
  };
}
