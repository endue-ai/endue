// What Studio does for an endue agent, without a DOM: read its detail, save an inspector's fields,
// enable or disable it, delete it once its name is typed, and sign in to endue ID (desk.account.sign-in). Every change reads the detail again, as the web
// refetches after each mutation; there is no Save-all.

import { caught } from "@endue-ai/ui";
import { t, wording } from "./say.js";
import { deleteConfirmed, NAME_MAX } from "./studio.js";

/**
 * @typedef {import("./studio-api.js").StudioApi} StudioApi
 * @typedef {import("./studio-api.js").EndueDetail} EndueDetail
 * @typedef {{ loading: boolean, saving: boolean, deleting: boolean, error?: string, failure?: unknown }} DetailState
 */

/** shell.open for endue.ai's pages only. */
const LINKS = /** @type {const} */ ({ permission: "shell:open", schemes: ["https"] });

/**
 * @param {object} options
 * @param {any} options.ctx         the app context: bridge and commands
 * @param {StudioApi} options.studio
 * @param {(question: import("@endue-ai/ui").ConfirmOptions) => Promise<boolean>} options.confirm
 * @param {() => void} options.redraw
 * @param {(said: import("@endue-ai/ui").Status) => void} options.say
 * @param {() => void} options.gone  the agent on screen was deleted
 */
export function createStudioActions({ ctx, studio, confirm, redraw, say, gone }) {
  /** @type {Map<string, EndueDetail>} */
  const details = new Map();
  /** @type {Map<string, DetailState>} */
  const states = new Map();
  const stateOf = (/** @type {string} */ id) => {
    let state = states.get(id);
    if (!state) {
      state = { loading: false, saving: false, deleting: false };
      states.set(id, state);
    }
    return state;
  };

  /** Read one agent's detail; what was shown stays while it reads. */
  const read = async (/** @type {string} */ id) => {
    const state = stateOf(id);
    state.loading = !details.has(id);
    delete state.error;
    redraw();
    try {
      details.set(id, await studio.detail(id));
    } catch (error) {
      state.error = wording(error);
      state.failure = error;
    }
    state.loading = false;
    redraw();
  };

  /** Run a change, say how it went, and read the detail again. */
  const change = async (
    /** @type {string} */ id,
    /** @type {() => Promise<unknown>} */ run,
    /** @type {string} */ done,
  ) => {
    const state = stateOf(id);
    if (state.saving) return;
    state.saving = true;
    redraw();
    try {
      await run();
      say(done);
    } catch (error) {
      say(caught(error, t("notice.failed")));
    }
    state.saving = false;
    await read(id);
  };

  /** What was typed is not taken, and why. */
  const refuse = (/** @type {string} */ text) => say({ text, tone: "warning" });

  const open = async (/** @type {string} */ target) => {
    try {
      await ctx.bridge.call("shell.open", { target, scope: LINKS });
    } catch (error) {
      say(caught(error, t("notice.openFailed", { target })));
    }
  };

  return {
    read,
    detailOf: (/** @type {string} */ id) => details.get(id),
    /** @returns {DetailState} */
    stateOf: (/** @type {string} */ id) => ({ ...stateOf(id) }),
    say,
    /** Keep an inspector's fields. */
    save(
      /** @type {string} */ id,
      /** @type {string} */ facet,
      /** @type {Record<string, string>} */ values,
    ) {
      if (facet === "identity") {
        const name = (values.name ?? "").trim();
        if (!name || [...name].length > NAME_MAX)
          return Promise.resolve(refuse(t("notice.nameLength", { max: NAME_MAX })));
        // At most eight language tags, each once; a role is kept only when it has words.
        const languages = [
          ...new Set(
            (values.languages ?? "")
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean),
          ),
        ].slice(0, 8);
        const role = (values.role ?? "").trim();
        const edit = {
          name,
          ...(role ? { role } : {}),
          description: (values.description ?? "").trim(),
          ...(languages.length ? { languages } : {}),
        };
        return change(id, () => studio.update(id, edit), t("notice.saved"));
      }
      if (facet === "prompt") {
        const content = values.prompt ?? "";
        if (!content.trim()) return Promise.resolve(refuse(t("notice.promptEmpty")));
        return change(id, () => studio.setPrompt(id, content), t("notice.promptSaved"));
      }
      if (facet === "settings") {
        const visibility = values.visibility ?? "private";
        const model = (values.model ?? "").trim();
        return change(id, () => studio.update(id, { visibility, model }), t("notice.saved"));
      }
      return Promise.resolve();
    },
    /** Put an earlier prompt revision back in force. */
    restore: (/** @type {string} */ id, /** @type {number} */ rev) =>
      change(id, () => studio.restorePrompt(id, rev), t("notice.restored", { rev })),
    /** An inspector's button: enable, disable, or start deleting. */
    async act(/** @type {string} */ id, /** @type {string} */ action) {
      if (action === "enable")
        return change(id, () => studio.setStatus(id, "active"), t("notice.enabled"));
      if (action === "disable") {
        const [title, body] = [t("confirm.disable"), t("confirm.disableText")];
        if (!(await confirm({ title, body, action: t("action.disable") }))) return;
        return change(id, () => studio.setStatus(id, "inactive"), t("notice.disabled"));
      }
      if (action === "delete") {
        stateOf(id).deleting = true;
        redraw();
      }
    },
    cancelDelete(/** @type {string} */ id) {
      stateOf(id).deleting = false;
      redraw();
    },
    /** Delete the agent, once `typed` is its name exactly. */
    async confirmDelete(/** @type {string} */ id, /** @type {string} */ typed) {
      const name = details.get(id)?.agent.name ?? "";
      if (!deleteConfirmed(typed, name)) {
        refuse(t("notice.typeName"));
        return false;
      }
      const state = stateOf(id);
      state.saving = true;
      redraw();
      try {
        await studio.remove(id);
      } catch (error) {
        state.saving = false;
        say(caught(error, t("notice.notDeleted")));
        return false;
      }
      details.delete(id);
      states.delete(id);
      gone();
      say(t("notice.deleted"));
      return true;
    },
    /** A web page in the person's browser: a link in an answer, the public catalog. */
    link: (/** @type {string} */ href) => open(href),
    /** An endue conversation on endue.ai: chatting with endue agents in the desk comes later. */
    openConversation: (/** @type {string} */ agentId, /** @type {string} */ conversationId) =>
      open(
        `https://endue.ai/agents/${encodeURIComponent(agentId)}/conversations/${encodeURIComponent(conversationId)}`,
      ),
    /** Start signing in to endue ID, as the account menu does. */
    async signIn() {
      try {
        await ctx.commands.run("desk.account.sign-in");
      } catch (error) {
        say(caught(error, t("notice.signInFailed")));
      }
    },
  };
}
