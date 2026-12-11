// The permissions app without its DOM: it is the prompter, answering perm.prompt and an agent's
// perm.approval (ADR 0078) one card at a time in front of everything (`overlay.js`), and it lists
// every caller's grants and this session's refusals. It only talks to the bridge, its surface and a
// view, so the SDK's test host runs it with a recording view.
import { answeredLabel, approvalModel } from "./approval.js";
import { cardsOf, codeOf, idOf } from "./cards.js";
import { connectionReview } from "./connection-review.js";
import { describeCaller, describePermission, durationLabel } from "./describe.js";
import { createEnds } from "./ends.js";
import { grantList, parentOffer, promptModel } from "./model.js";
import { createOverlay } from "./overlay.js";
import { createRefusals, refusalItems } from "./refusals.js";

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
 * @typedef {"once" | "session" | "always" | "parent" | "refuse" | "task" | "app" | "deny"}
 *   Choice
 * @typedef {{ kind: "prompt", data: PermPromptData } | { kind: "approval", data: PermApprovalData }} Card
 * @typedef {Pick<AppContext["surface"], "show" | "hide">} Surface
 * @typedef {Pick<AppContext["state"], "get" | "set">} State
 */

const MANAGE = { permission: "perm:manage" };
const APPS = { permission: "app:manage" };
const CHANGES = { permission: "events:subscribe", names: ["perm.changed", "log.entry"] };
const DURATIONS = new Set(["once", "session", "always"]);
const APPROVALS = new Set(["once", "task", "always", "app", "deny"]);
/** How many answered cards are remembered, so one delivered again is not asked twice. */
const SETTLED = 256;

const NO_SURFACE = { show() {}, hide() {} };

/**
 * @param {Pick<AppContext, "bridge" | "messages"> & { surface?: Surface, state?: State }} ctx
 * @param {View} view
 */
export function createPermissions({ bridge, surface = NO_SURFACE, state, messages }, view) {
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
    if (card.kind === "prompt") return promptModel(card.data, apps, waiting, t);
    return approvalModel(card.data, apps, waiting, t, language(), ends.of(card.data));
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

  /** The card in front, in the dialog it belongs to; the other dialog closes first. */
  const showPrompt = () => {
    const [front] = queue;
    const waiting = queue.length - 1;
    if (front?.kind === "prompt") {
      view.approval(null);
      const review = reviewOf(front.data);
      view.prompt(promptModel(front.data, apps, waiting - (review?.other.length ?? 0), t, review));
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
    const id = idOf(card);
    if (settled.has(`${card.kind}:${id}`)) return;
    if (queue.some((c) => c.kind === card.kind && idOf(c) === id)) return;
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

  /** @param {string} grantId */
  const revoke = async (grantId) => {
    const held = grants?.find((g) => g.grant.grantId === grantId);
    if (!held) return;
    const { label } = describePermission(held.grant.permission, t);
    const { name } = describeCaller(held.caller, apps, t);
    try {
      await bridge.call("perm.revoke", { grantId, scope: MANAGE });
    } catch (error) {
      view.status(t("status.revokeFailed", { label, name, code: codeOf(error) }));
      return;
    }
    // Undo grants the same permission again, for as long as it was held (SH-13).
    const undo = async () => {
      try {
        await bridge.call("perm.grant", {
          caller: held.caller,
          permission: held.grant.permission,
          duration: held.grant.duration,
          reason: "The person undid revoking it in Permissions",
          scope: MANAGE,
        });
      } catch (error) {
        view.status(t("status.undoFailed", { label, name, code: codeOf(error) }));
        return;
      }
      view.status(t("status.undone", { label, name }));
      await refresh();
    };
    view.status(t("status.revoked", { label, name }), {
      label: t("status.undo"),
      run: () => void undo(),
    });
    await refresh();
  };

  /**
   * Take a refusal back: grant what was asked, for as long as it was asked. The core forgets the
   * refusal with the grant, so the caller's next try works without a question.
   * @param {string} key
   */
  const allow = async (key) => {
    const refusal = refusals.find(key);
    if (!refusal) return;
    const { label } = describePermission(refusal.permission, t);
    const { name } = describeCaller(refusal.caller, apps, t);
    try {
      await bridge.call("perm.grant", {
        caller: refusal.caller,
        permission: refusal.permission,
        duration: refusal.duration,
        reason: "The person allowed it in Permissions after refusing it",
        scope: MANAGE,
      });
    } catch (error) {
      view.status(t("status.allowFailed", { name, label, code: codeOf(error) }));
      return;
    }
    refusals.remove(key);
    keep();
    view.status(
      t("status.allowed", {
        name,
        what: label,
        duration: durationLabel(refusal.duration, t),
      }),
    );
    await refresh();
  };

  /**
   * Answer the prompt on screen. "parent" grants the parent folder the core offered instead, for the
   * duration asked. Any failure (decided, withdrawn or refused) still moves on, so the overlay never
   * traps the person. A refusal is listed, to be taken back.
   * @param {PermPromptData} prompt
   * @param {Choice} choice
   */
  const answerPrompt = async (prompt, choice) => {
    const parent = choice === "parent" ? parentOffer(prompt, t) : null;
    if (choice === "parent" ? !parent : choice !== "refuse" && !DURATIONS.has(choice)) return;
    answering = true;
    const prompts = [prompt, ...(reviewOf(prompt)?.other ?? [])];
    const granted = choice !== "refuse";
    const duration = parent ? prompt.duration : /** @type {GrantDuration} */ (choice);
    const [first = "", second] = prompts.map(
      ({ permission }) => describePermission(permission, t).label,
    );
    const label = second === undefined ? first : t("prompt.and", { first, second });
    const { name } = describeCaller(prompt.caller, apps, t);
    const what = parent ? t("prompt.inAllOf", { label, folder: parent.folder }) : label;
    let said;
    const results = await Promise.allSettled(
      prompts.map(async (part) => {
        await bridge.call("perm.answer", {
          promptId: part.promptId,
          granted,
          ...(granted ? { duration } : {}),
          ...(parent ? { parent: true } : {}),
          scope: MANAGE,
        });
        if (!granted) {
          const { caller, permission, duration: asked } = part;
          refusals.add({ caller, permission, duration: asked });
          keep();
        }
      }),
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed) said = t("status.answerFailed", { name, code: codeOf(failed.reason) });
    else
      said = granted
        ? t("status.allowed", { name, what, duration: durationLabel(duration, t) })
        : t("status.refused", { name, label });
    answering = false;
    for (const part of prompts) {
      const at = queue.findIndex((c) => c.kind === "prompt" && idOf(c) === part.promptId);
      if (at >= 0) settle(queue.splice(at, 1)[0]);
    }
    // The dialog stays open for the next card; the live region says that it changed.
    moveOn(said);
  };

  /**
   * Answer an agent's call waiting for approval and advance the queue.
   * @param {PermApprovalData} data
   * @param {Choice} choice
   */
  const approve = async (data, choice) => {
    if (
      !APPROVALS.has(choice) ||
      (choice === "task" && !data.task) ||
      (choice === "always" && !data.always) ||
      (choice === "app" && !data.untilStopApp)
    )
      return;
    const answer = /** @type {import("@endue-ai/bridge").ApprovalAnswer} */ (choice);
    answering = true;
    let said;
    try {
      const params = { approvalId: data.approvalId, answer, scope: MANAGE };
      await bridge.call("perm.approve", params);
      said = answeredLabel(data, answer, apps, t);
    } catch (error) {
      said = t("status.answerFailed", {
        name: describeCaller(data.caller, apps, t).name,
        code: codeOf(error),
      });
    }
    answering = false;
    const card = queue.shift();
    if (card) settle(card);
    moveOn(said);
  };

  /** Answer the card on screen with the person's choice. @param {Choice} choice */
  const answer = async (choice) => {
    const [front] = queue;
    if (!front || answering) return;
    if (front.kind === "prompt") return answerPrompt(front.data, choice);
    return approve(front.data, choice);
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

  for (const card of cardsOf(saved?.cards)) enqueue(card);

  bridge.onEvent((event) => {
    if (event.event === "perm.changed") void refresh();
    else if (event.event === "perm.prompt") enqueue({ kind: "prompt", data: event.data });
    else if (event.event === "perm.approval") enqueue({ kind: "approval", data: event.data });
    else if (event.event === "perm.settled") settledElsewhere(event.data);
    else if (event.event === "app.changed") void loadApps().then(showNames);
    else if (event.event === "log.entry" && refusals.hear(event.data)) keep();
  });

  const ready = (async () => {
    await Promise.all([loadApps(), subscribe()]);
    showNames();
    await refresh();
  })();

  const { opened, hidden, close: closeList } = overlay;
  return {
    ready,
    revoke,
    allow,
    answer,
    key,
    opened,
    hidden,
    close: closeList,
    dismiss,
    /** The language changed: everything on screen is worded again. */
    speak: showNames,
  };
}
