// The studio's writing side without its DOM: the drafts, the one open, the review, publishing to
// each chosen account (`<connector>.post.publish`, the pictures as files the core uploads), replying
// and deleting, and the key's permission to publish (account.connectors.*). page.js and composer.js
// draw what model() says; agent-write.js answers agents with the same steps.
import { caught } from "@endue-ai/ui";
import { codeOf, createAsks } from "./asks.js";
import { createDrafts } from "./drafts.js";
import { capabilitiesOf, fitOf, postFor, takesTitle } from "./fit.js";
import { createHelp } from "./help.js";
import { createTrouble } from "./trouble.js";

/**
 * @typedef {import("./drafts.js").Draft} Draft
 * @typedef {import("./drafts.js").Outcome} Outcome
 * @typedef {import("./model.js").Account} Account
 * @typedef {import("./model.js").Post} Post
 * @typedef {{ items: import("@endue-ai/bridge").Item[], accounts: Account[] }} Snapshot
 */

const PICK_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "mp4", "mov"];
const SAVE_MS = 300;
/** How long a deleted draft can be taken back before it goes to the trash (CT-22). */
export const UNDO_MS = 6000;
/** Errors after which the post may be up: the answer was lost on the way. */
const LOST = ["timeout", "io_error", "unavailable", "cancelled"];
/** Whether the network may have done what was asked, though its answer never came. */
export const lost = (/** @type {unknown} */ e) => LOST.includes(codeOf(e));
const messageOf = (/** @type {unknown} */ e) => (e instanceof Error ? e.message : String(e));
/** What went wrong in the network's own words: a failed command's message without its name. */
const wordsOf = (/** @type {unknown} */ e) =>
  e instanceof Error && e.name === "CommandFailed"
    ? e.message.replace(/^[^:]+: [a-z_]+: /, "")
    : messageOf(e);
const https = (/** @type {unknown} */ v) =>
  typeof v === "string" && v.startsWith("https://") ? v : undefined;

/**
 * @param {import("@endue-ai/app-sdk").AppContext} ctx
 * @param {{
 *   snapshot(): Snapshot, redraw(): void, t(id: string, params?: Record<string, unknown>): string,
 *   language(): string,
 * }} deps
 */
export function createWriter(ctx, deps) {
  const help = createHelp(ctx);
  const { granted, fs, account, mayDo } = createAsks(ctx, deps);
  const trouble = createTrouble(deps.redraw);
  const w = {
    /** @type {Draft[]} */ drafts: [],
    /** @type {Draft | null} */ current: null,
    review: false,
    /** What the key may do, as the review last read it; null when it could not. */
    /** @type {string[] | null} */ may: null,
    busy: false,
    /** A draft was just deleted: the drafts view offers Undo until it goes to the trash. */
    removed: false,
    /** @type {{ what: string, network: string, state: "asking" | "ready" | "failed", text: string, error?: unknown } | null} */
    help: null,
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** The deleted draft waiting for its Undo window to end. */
  /** @type {{ id: string, timer: ReturnType<typeof setTimeout> } | null} */
  let removing = null;
  /** Its Undo window ended: the draft's folder goes to the trash; `only` names whose window. */
  const trashNow = async (/** @type {typeof removing} */ only = removing) => {
    const r = removing;
    if (!r || r !== only) return;
    clearTimeout(r.timer);
    removing = null;
    w.removed = false;
    /** @type {unknown} */
    const why = await store.remove(r.id).then(
      () => undefined,
      (e) => e,
    );
    await actions.refresh();
    if (why !== undefined) trouble.say("list", caught(why, deps.t("removeFailed")));
  };
  const store = createDrafts(fs);

  /** Takes back that the open draft is not saved. */
  let saved = () => {};
  const notSaved = (/** @type {unknown} */ e) => {
    const retry = () => void flush().catch(notSaved);
    saved = trouble.say("draft", { ...caught(e, deps.t("writeFailed")), retry });
  };
  const flush = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (!w.current) return;
    await store.save(w.current);
    saved();
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void flush().catch(notSaved), SAVE_MS);
  };

  /** The accounts as the composer shows them, each with how the open draft fits it. */
  function accountsOf(/** @type {Draft} */ draft) {
    const { items, accounts } = deps.snapshot();
    return accounts.map((a) => {
      const caps = capabilitiesOf(items, a.key);
      return {
        ...a,
        caps,
        chosen: draft.accounts.includes(a.key),
        fit: fitOf(caps, draft, a),
        post: postFor(caps, draft, (f) => store.pathOf(draft, f), false),
        outcome: draft.outcome[a.key],
      };
    });
  }

  /** The chosen accounts Publish goes to: they take the post and have not published it. */
  const readyOf = (/** @type {Draft} */ draft) =>
    accountsOf(draft).filter(
      (a) => a.chosen && a.fit.problems.length === 0 && a.outcome?.state !== "published",
    );

  /** Publish the draft to each account by key, one after another; each answers on its own. */
  async function publishTo(/** @type {Draft} */ draft, /** @type {string[]} */ keys) {
    await mayDo("publish");
    const keep =
      (await ctx.settings.get("endue.social-studio.keep-location").catch(() => false)) === true;
    const { items, accounts } = deps.snapshot();
    for (const key of keys) {
      const to = accounts.find((a) => a.key === key);
      if (!to || draft.outcome[key]?.state === "published") continue;
      const caps = capabilitiesOf(items, key);
      const post = postFor(caps, draft, (f) => store.pathOf(draft, f), keep);
      /** @type {Outcome} */
      let outcome;
      try {
        const answer = /** @type {any} */ (
          await ctx.commands.run(`${to.source.connector}.post.publish`, {
            instance: to.source.instance,
            ...post,
          })
        );
        outcome = {
          state: "published",
          ...(typeof answer?.id === "string" ? { id: answer.id } : {}),
          ...(https(answer?.url) ? { url: https(answer.url) } : {}),
        };
      } catch (e) {
        const code = codeOf(e);
        outcome = {
          state: lost(e) ? "unknown" : "failed",
          why: wordsOf(e),
          ...(code === "" ? {} : { code }),
        };
      }
      draft.outcome[key] = outcome;
      await store.save(draft).catch(notSaved);
      deps.redraw();
    }
    return keys.map((key) => ({ account: key, ...draft.outcome[key] }));
  }

  const actions = {
    async refresh() {
      trouble.clear("list");
      const listed = await store.list().catch((e) => {
        const retry = () => void actions.refresh();
        trouble.say("list", { ...caught(e, deps.t("draftsFailed")), retry });
        return w.drafts;
      });
      w.drafts = listed.filter((d) => d.id !== removing?.id);
      deps.redraw();
    },
    async create(/** @type {Partial<Draft>} */ init = {}) {
      await flush().catch(notSaved);
      const draft = store.create(init);
      w.current = draft;
      w.help = null;
      // One that cannot be written yet still opens, and says so: what is typed is tried again.
      await store.save(draft).catch(notSaved);
      await actions.refresh();
      return draft;
    },
    async open(/** @type {string} */ id) {
      await flush().catch(notSaved);
      try {
        w.current = await store.read(id);
      } catch (e) {
        trouble.say("list", caught(e, deps.t("draftFailed")));
        return;
      }
      trouble.clear("list");
      w.review = false;
      w.help = null;
      deps.redraw();
    },
    /** @param {{ text?: string, title?: string }} change */
    edit(change) {
      if (!w.current) return;
      Object.assign(w.current, change);
      later();
      deps.redraw();
    },
    async addPictures() {
      const draft = w.current;
      if (!draft) return;
      const picked = await ctx.bridge.call("dialog.open", {
        kind: "files",
        multiple: true,
        title: deps.t("addPictures"),
        filters: [{ name: deps.t("pickFilter"), extensions: PICK_EXTENSIONS }],
      });
      if (picked.cancelled) return;
      for (const path of picked.paths) {
        await store.addMedium(draft, path).catch((e) => {
          const name = path.split("/").pop() ?? path;
          trouble.say(
            "draft",
            codeOf(e) === "unsupported_type"
              ? { text: deps.t("notPicture", { name }), tone: "warning" }
              : caught(e, deps.t("pictureFailed", { name })),
          );
        });
      }
      await flush().catch(notSaved);
      deps.redraw();
    },
    /** @param {string} file @param {string | null} alt null removes the picture */
    medium(file, alt) {
      if (!w.current) return;
      if (alt === null) w.current.media = w.current.media.filter((m) => m.file !== file);
      else for (const m of w.current.media) if (m.file === file) m.alt = alt;
      later();
      deps.redraw();
    },
    toggle(/** @type {string} */ key) {
      if (!w.current) return;
      const on = w.current.accounts.includes(key);
      w.current.accounts = on
        ? w.current.accounts.filter((k) => k !== key)
        : [...w.current.accounts, key];
      later();
      deps.redraw();
    },
    /** Open the review (and learn whether the key may publish yet), or close it. */
    async review(/** @type {boolean} */ open) {
      w.review = open && Boolean(w.current) && readyOf(/** @type {Draft} */ (w.current)).length > 0;
      deps.redraw();
      if (!w.review) return;
      const status = await account().catch(() => null);
      w.may = status ? (status.may ?? []) : null;
      deps.redraw();
    },
    async publish(/** @type {string[] | undefined} */ only) {
      const draft = w.current;
      if (!draft || w.busy) return;
      const keys = only ?? readyOf(draft).map((a) => a.key);
      w.review = false;
      w.busy = true;
      trouble.clear("draft");
      deps.redraw();
      try {
        await flush();
        await publishTo(draft, keys);
      } catch (e) {
        // Nothing went out: the key may not publish, or the draft could not be saved first.
        trouble.say("draft", caught(e, deps.t("publishFailed")));
      } finally {
        w.busy = false;
        await actions.refresh();
      }
    },
    /** Delete a draft: it leaves at once and goes to the trash once Undo is no longer offered. */
    async remove(/** @type {string} */ id) {
      // What was typed is saved first, so Undo brings it back as it was.
      // A second press on the same draft (a double click) changes nothing.
      if (removing?.id === id) return;
      await flush().catch(notSaved);
      await trashNow();
      if (w.current?.id === id) w.current = null;
      /** @type {NonNullable<typeof removing>} */
      const entry = { id, timer: setTimeout(() => void trashNow(entry), UNDO_MS) };
      removing = entry;
      w.removed = true;
      await actions.refresh();
    },
    /** Undo: the draft was never moved, so it is listed again. */
    async undoRemove() {
      if (!removing) return;
      clearTimeout(removing.timer);
      removing = null;
      w.removed = false;
      await actions.refresh();
    },
    async help(
      /** @type {"shorten" | "adapt"} */ what,
      /** @type {string} */ network,
      /** @type {number | undefined} */ limit,
    ) {
      const draft = w.current;
      if (!draft) return;
      w.help = { what, network, state: "asking", text: "" };
      deps.redraw();
      try {
        const job = {
          what,
          text: draft.text,
          network,
          language: deps.language(),
          ...(limit ? { limit } : {}),
        };
        const text = await granted(() => help.ask(job), { permission: "brain:ask" }, "help");
        w.help = { what, network, state: "ready", text };
      } catch (e) {
        w.help = { what, network, state: "failed", text: "", error: e };
      }
      deps.redraw();
    },
    keepHelp(/** @type {boolean} */ keep) {
      if (keep && w.help?.state === "ready") actions.edit({ text: w.help.text });
      w.help = null;
      deps.redraw();
    },
    /** @param {Post} post @param {string} text */
    async reply(post, text) {
      await mayDo("publish");
      return ctx.commands.run(`${post.source.connector}.post.reply`, {
        instance: post.source.instance,
        id: post.id,
        text,
      });
    },
    /** @param {Post} post */
    async deletePost(post) {
      await mayDo("delete");
      return ctx.commands.run(`${post.source.connector}.post.delete`, {
        instance: post.source.instance,
        id: post.id,
      });
    },
    flush,
    /** The window goes: save what was typed, and trash a deleted draft whose Undo is still offered. */
    leave: async () => {
      await flush();
      await trashNow();
    },
  };

  /** What the account's record lets the person do with a post open in the detail. */
  function postActions(/** @type {Post} */ post) {
    const caps = capabilitiesOf(deps.snapshot().items, post.account);
    const remove = post.kind === "post" ? caps?.delete_post : caps?.delete_comment;
    return { reply: caps?.reply === true, delete: post.self && remove === true };
  }

  function model() {
    const draft = w.current;
    const accounts = draft ? accountsOf(draft) : [];
    return {
      drafts: w.drafts,
      current: draft,
      accounts,
      titled: accounts.some((a) => a.chosen && takesTitle(a.caps)),
      ready: draft ? readyOf(draft) : [],
      review: w.review,
      may: w.may,
      busy: w.busy,
      trouble: trouble.shown,
      removed: w.removed,
      help: w.help,
    };
  }

  return { actions, model, postActions, publishTo, choices: accountsOf, store, state: w };
}
