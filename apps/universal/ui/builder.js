// The view builder (ADR 0102): pick a source (a file, a URL, a command or the desk's items), load it,
// pick a shape, map fields to the roles it draws and see each change at once in the preview beside
// it, then save the universal view as `~/.desk/views/<id>.yaml` with view.save, the same file Eris's
// Apply writes. The preview is loaded once per source: a shape or a field only redraws it. The name
// and Save stay in sight below the steps, whatever the height. Controls are the design system's kit
// classes (ADR 0090); a source that fails says why in words (words.js).
import { errorPanel } from "@endue-ai/ui";
import { missingAccess } from "./access.js";
import {
  fieldsOf,
  freeId,
  inputOf,
  KINDS,
  ROLES,
  SHAPES,
  sourceOf,
  suggestMap,
  viewOf,
} from "./build-model.js";
import { elements, labelAll } from "./label.js";
import { failureText } from "./words.js";

/**
 * @typedef {import("./open.js").UniversalView} UniversalView
 * @typedef {import("./open.js").UniversalData} UniversalData
 * @typedef {import("./open.js").UniversalType} UniversalType
 * @typedef {import("./build-model.js").SourceKind} SourceKind
 * @typedef {import("../../../packages/app-sdk/src/index").AppContext} AppContext
 * @typedef {{ saved(view: UniversalView): void, cancelled(): void }} BuilderHooks
 * @typedef {import("../../../packages/app-sdk/src/index").UniversalMade} Made
 */

const SOURCES = /** @type {const} */ ([
  { kind: "file", hint: "~/boards/launch.yaml" },
  { kind: "url", hint: "https://example.com/feed.yaml" },
  { kind: "command", hint: "desk.universal.folder" },
  { kind: "items", hint: "" },
]);

/** @param {HTMLElement} host @param {AppContext} ctx @param {BuilderHooks} hooks */
export function createBuilder(host, ctx, hooks) {
  const { t } = ctx.messages;
  const doc = host.ownerDocument ?? document;
  const { el, section } = elements(doc);

  const root = el("section", { class: "builder", "data-label": "builder.label" });
  // The steps scroll; the name and the actions under them do not.
  const side = el("div", { class: "build-side" });
  const form = el("div", { class: "build-form" });
  const foot = el("div", { class: "build-foot" });
  side.append(form, foot);
  const pane = el("div", { class: "build-preview" });
  const preview = /** @type {HTMLElement & { view: unknown, data: unknown }} */ (
    el("desk-universal-view", { state: "empty" })
  );
  pane.append(preview);
  root.append(side, pane);

  // Source.
  const source = section("builder.source");
  const tabs = el("div", {
    class: "desk-tabs",
    role: "tablist",
    "data-label": "builder.source",
  });
  const input = /** @type {HTMLInputElement} */ (
    el("input", { class: "desk-field", type: "text", "data-label": "builder.where" })
  );
  const args = /** @type {HTMLTextAreaElement} */ (
    el("textarea", { class: "desk-field", rows: "2", "data-label": "builder.args" })
  );
  args.placeholder = '{ "path": "~/notes" }';
  const kinds = el("div", { class: "build-kinds" });
  for (const kind of KINDS) {
    const label = el("label", { class: "desk-choice" });
    label.append(
      el("input", { class: "desk-check", type: "checkbox", value: kind }),
      el("span", { "data-t": `kind.${kind}` }),
    );
    kinds.append(label);
  }
  const load = el("button", { class: "desk-btn", type: "button", "data-t": "builder.load" });
  const status = el("div", { class: "build-status", role: "status" });
  source.append(tabs, input, args, kinds, load, status);

  // Shape, fields, name, save.
  const shape = section("builder.shape");
  const shapes = el("div", {
    class: "desk-tabs",
    role: "group",
    "data-label": "builder.shape",
  });
  shape.append(shapes);
  const fields = section("builder.fields");
  const roles = el("div", { class: "build-roles" });
  fields.append(roles);
  const name = section("builder.name");
  const title = /** @type {HTMLInputElement} */ (
    el("input", {
      class: "desk-field",
      type: "text",
      "data-label": "builder.name",
      "data-example": "builder.nameHint",
    })
  );
  name.append(title);
  const actions = el("div", { class: "build-actions" });
  const save = el("button", {
    class: "desk-btn desk-btn-primary",
    type: "button",
    "data-t": "builder.save",
  });
  const cancel = el("button", {
    class: "desk-btn desk-btn-quiet",
    type: "button",
    "data-t": "builder.cancel",
  });
  actions.append(save, cancel);
  form.append(source, shape, fields);
  foot.append(name, actions);

  /** @type {{ kind: SourceKind, id?: string, type: UniversalType, map: Record<string, string>,
   *   source?: import("./open.js").UniversalView["source"], data: UniversalData | null,
   *   made?: Made }} */
  const state = { kind: "file", type: "list", map: {}, data: null };
  let loadTurn = 0;
  /** The preview's message while it shows a failure, worded again on a change. @type {(() => string) | undefined} */
  let reason;

  const drawTabs = () => {
    tabs.replaceChildren(
      ...SOURCES.map((s) => {
        const tab = el("button", {
          class: "desk-tab",
          type: "button",
          role: "tab",
          "aria-selected": String(s.kind === state.kind),
          "data-source": s.kind,
        });
        tab.textContent = t(`source.${s.kind}`);
        tab.addEventListener("click", () => builder.pick(s.kind));
        return tab;
      }),
    );
    const hint = SOURCES.find((s) => s.kind === state.kind)?.hint ?? "";
    input.hidden = state.kind === "items";
    input.placeholder = hint;
    args.hidden = state.kind !== "command";
    kinds.hidden = state.kind !== "items";
  };
  const drawShapes = () => {
    shapes.replaceChildren(
      ...SHAPES.map((s) => {
        const button = el("button", {
          class: "desk-tab",
          type: "button",
          "aria-pressed": String(s.type === state.type),
          "data-shape": s.type,
        });
        button.textContent = t(`shape.${s.type}`);
        button.addEventListener("click", () => builder.shape(s.type));
        return button;
      }),
    );
  };
  const drawRoles = () => {
    const known = fieldsOf(state.data);
    roles.replaceChildren(
      ...ROLES[state.type].map((role) => {
        const row = el("label", { class: "build-role" });
        const select = /** @type {HTMLSelectElement} */ (
          el("select", { class: "desk-field", "data-role": role })
        );
        const own = known.includes(role) ? t("builder.same", { field: role }) : t("builder.none");
        select.append(el("option", { value: "" }, own));
        for (const field of known) select.append(el("option", { value: field }, field));
        select.value = state.map[role] ?? "";
        select.addEventListener("change", () => builder.role(role, select.value));
        row.append(el("span", {}, t(`role.${role}`)), select);
        return row;
      }),
    );
  };
  /** The view as it stands, or undefined before a source loads. */
  const current = () =>
    state.source
      ? viewOf({
          ...(state.id ? { id: state.id } : {}),
          title: title.value,
          type: state.type,
          source: state.source,
          map: state.map,
        })
      : undefined;
  const redraw = () => {
    const view = current();
    if (!view) return;
    const { source: _, ...shown } = view;
    preview.view = shown;
    save.toggleAttribute("disabled", !state.data);
  };
  /** What the status says, worded again when the language changes. @type {() => string | Node} */
  let saying = () => "";
  /** @param {() => string} said @param {boolean} [bad] */
  const say = (said, bad = false) => {
    saying = bad ? () => errorPanel(document, { title: said(), look: "compact" }) : said;
    status.replaceChildren(saying());
  };
  /** @param {SourceKind} kind */
  const inputFor = (kind) => {
    const checked = [...kinds.querySelectorAll("input")]
      .filter((box) => /** @type {HTMLInputElement} */ (box).checked)
      .map((box) => /** @type {HTMLInputElement} */ (box).value);
    return {
      kind,
      path: input.value,
      url: input.value,
      command: input.value,
      args: args.value,
      kinds: checked,
    };
  };

  const builder = {
    element: root,
    get state() {
      return state;
    },
    get preview() {
      return preview;
    },
    /** Start over, or edit `view`, its loads made for its opener (`made`, ADR 0948). */
    async start(/** @type {UniversalView | undefined} */ view, /** @type {Made} */ made) {
      loadTurn++;
      state.made = made;
      Object.assign(state, { kind: "file", type: "list", map: {}, data: null });
      delete state.id;
      delete state.source;
      title.value = view?.title ?? "";
      input.value = "";
      args.value = "";
      preview.data = null;
      preview.setAttribute("state", "empty");
      preview.removeAttribute("message");
      reason = undefined;
      say(() => t("builder.pick"));
      if (view) {
        const filled = inputOf(view.source);
        state.id = view.id;
        state.type = view.type;
        state.map = { ...(view.map ?? {}) };
        state.kind = filled.kind;
        input.value = filled.path ?? filled.url ?? filled.command ?? "";
        args.value = filled.args ?? "";
        /** @type {HTMLInputElement} */ for (const box of kinds.querySelectorAll("input"))
          box.checked = (filled.kinds ?? []).includes(/** @type {HTMLInputElement} */ (box).value);
      }
      drawTabs();
      drawShapes();
      drawRoles();
      save.toggleAttribute("disabled", true);
      if (view) await builder.load(false);
      else input.focus();
    },
    /** @param {SourceKind} kind */
    pick(kind) {
      loadTurn++;
      state.kind = kind;
      drawTabs();
      (kind === "items" ? kinds.querySelector("input") : input)?.focus();
    },
    /** Read the source the inputs name and show what it holds. */
    async load(ask = true) {
      const turn = ++loadTurn;
      const named = sourceOf(inputFor(state.kind));
      if ("problem" in named) {
        const { problem } = named;
        return say(() => t(problem), true);
      }
      const selected = JSON.stringify(named.source);
      const active = () => {
        const current = sourceOf(inputFor(state.kind));
        return (
          loadTurn === turn && "source" in current && JSON.stringify(current.source) === selected
        );
      };
      preview.removeAttribute("message");
      reason = undefined;
      preview.setAttribute("state", "loading");
      say(() => t("builder.loading"));
      try {
        let data;
        try {
          data = await ctx.universal.load(named.source, state.made);
        } catch (error) {
          const permission = missingAccess(error, named.source);
          if (!ask || !permission || !active()) throw error;
          const reply = await ctx.bridge
            .call("perm.request", {
              permission,
              again: true,
              reason: t("builder.reason"),
            })
            .catch(() => ({ granted: false }));
          if (!active()) return;
          if (!reply.granted) throw error;
          data = await ctx.universal.load(named.source, state.made);
        }
        if (!active()) return;
        const changed = JSON.stringify(named.source) !== JSON.stringify(state.source);
        state.source = named.source;
        state.data = data;
        if (changed) state.map = { ...suggestMap(data), ...state.map };
        if (!title.value && data.title) title.value = data.title;
        preview.data = data;
        preview.setAttribute("state", "ready");
        const known = fieldsOf(data);
        const fieldsText = `${known.slice(0, 6).join(", ")}${known.length > 6 ? ", …" : ""}`;
        say(() => t("builder.loaded", { count: data.entries.length, fields: fieldsText }));
        drawRoles();
        redraw();
      } catch (error) {
        if (!active()) return;
        const refused = /** @type {{ code?: string } | undefined} */ (error)?.code;
        const why = () => failureText(error, named.source, t);
        preview.setAttribute("state", refused === "permission_denied" ? "denied" : "error");
        // The preview says the same as the status, not "The source did not answer."
        if (refused !== "permission_denied") {
          preview.setAttribute("message", why());
          reason = why;
        }
        say(why, true);
      }
    },
    cancelLoad() {
      loadTurn++;
    },
    /** Every word of the builder, in the desk's language. */
    label() {
      labelAll(root, t);
      root.setAttribute("aria-label", t("builder.label"));
      preview.setAttribute("label", t("builder.preview"));
      if (tabs.hasChildNodes()) {
        drawTabs();
        drawShapes();
        drawRoles();
      }
      status.replaceChildren(saying());
      if (reason && preview.hasAttribute("message")) preview.setAttribute("message", reason());
    },
    /** @param {UniversalType} type */
    shape(type) {
      state.type = type;
      drawShapes();
      drawRoles();
      redraw();
    },
    /** @param {string} role @param {string} field */
    role(role, field) {
      if (field) state.map[role] = field;
      else delete state.map[role];
      redraw();
    },
    /** Save the view: a new one under a free `my.<slug>`, an edited one under its own id. */
    async save() {
      const view = current();
      if (!view || !state.data) return;
      const id = state.id ?? (await freeId(ctx.views, view.title ?? "view"));
      const kept = { ...view, id };
      try {
        await ctx.views.save(kept);
      } catch (error) {
        const refused = /** @type {{ code?: string }} */ (error)?.code === "permission_denied";
        return say(
          () => (refused ? t("builder.notAllowed") : t("builder.notWritten", { id })),
          true,
        );
      }
      state.id = id;
      hooks.saved(kept);
    },
  };

  load.addEventListener("click", () => void builder.load());
  input.addEventListener("keydown", (event) => {
    if (/** @type {KeyboardEvent} */ (event).key === "Enter") void builder.load();
  });
  title.addEventListener("input", redraw);
  save.addEventListener("click", () => void builder.save());
  cancel.addEventListener("click", () => {
    builder.cancelLoad();
    hooks.cancelled();
  });
  host.append(root);
  builder.label();
  return builder;
}
