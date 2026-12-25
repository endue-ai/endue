/**
 * Settings › Brain, Connections (ADR 0712): each connection with where it is, its address, whether
 * a key is kept for it, its model and what Check found; the OpenAI-compatible servers found on this
 * computer, each added in one press; and Add connection, whose presets fill the address. The key is
 * a password field, sent once with brain.connections.set and cleared; it is never shown again.
 */
import type {
  BrainConnectionInfo,
  BrainConnectionsCheckResult,
  BrainFoundServer,
} from "@endue-ai/bridge";
import { failureLine, failureWords } from "../failure";
import { h } from "../shell/dom";

/** A server a connection can start from: its name, its address and whether it needs a key. */
export interface Preset {
  id: string;
  name: string;
  url: string;
  key: boolean;
}

export const PRESETS: readonly Preset[] = [
  { id: "lmstudio", name: "LM Studio", url: "http://127.0.0.1:1234/v1", key: false },
  { id: "llamacpp", name: "llama.cpp", url: "http://127.0.0.1:8080/v1", key: false },
  { id: "vllm", name: "vLLM", url: "http://127.0.0.1:8000/v1", key: false },
  { id: "ollama", name: "Ollama", url: "http://127.0.0.1:11434/v1", key: false },
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1", key: true },
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1", key: true },
  {
    id: "gemini",
    name: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
    key: true,
  },
  { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1", key: true },
  { id: "other", name: "", url: "", key: false },
];

/** What Add connection hands over: the connection, and its key when one was typed. */
export interface Added {
  connection: {
    id: string;
    kind: "openai-compatible";
    name: string;
    url: string;
    model: string;
    window?: number;
    images?: boolean;
  };
  key?: string;
}

type Tr = (key: string, vars?: Record<string, string>) => string;

/** An id for `name` that none of `taken` has: lowercase letters, digits and -, 40 at most. */
export function idFor(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "connection";
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** What Check found, in words. */
function checkedSaid(checked: BrainConnectionsCheckResult, tr: Tr): string {
  const parts = [tr("checked", { ms: String(checked.ms) })];
  if (checked.tools !== undefined) parts.push(checked.tools ? tr("tools") : tr("noTools"));
  if (checked.window) parts.push(tr("window", { tokens: checked.window.toLocaleString("en") }));
  return parts.join(" · ");
}

/** Why a connection did not answer Check: a refused key is the person's to mend, here. */
function unanswered(error: string | undefined, tr: Tr): HTMLElement {
  const { kind } = failureWords(error);
  const key = kind === "signedOut" || kind === "forbidden";
  return failureLine({ title: tr("failed"), error, ...(key && { cause: tr("keyRefused") }) });
}

/** One connection: where it is, its key, its model, what Check found, Check and Remove. */
export function connectionRow(
  c: BrainConnectionInfo,
  checked: BrainConnectionsCheckResult | "checking" | undefined,
  tr: Tr,
  act: { check(id: string): void; remove(id: string): void },
): HTMLElement {
  const where = c.onThisComputer ? tr("here") : tr("away");
  const key = c.onThisComputer && !c.hasKey ? "" : c.hasKey ? tr("keyKept") : tr("noKey");
  const model = [c.model, c.window ? tr("window", { tokens: String(c.window) }) : ""];
  const found = checked === "checking" ? undefined : checked;
  const said =
    checked === "checking" ? tr("checking") : found?.ok ? checkedSaid(found, tr) : undefined;
  return h(
    "div",
    { class: "settings-row connection-instance", "data-brain-connection": c.id },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, c.name),
      h("p", {}, [where, c.url, key].filter(Boolean).join(" · ")),
      h("p", {}, model.filter(Boolean).join(" · ")),
      said ? h("p", { class: "brain-check", role: "status" }, said) : null,
    ),
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-brain-check": c.id,
          disabled: checked === "checking",
          onClick: () => act.check(c.id),
        },
        tr("check"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-brain-remove": c.id,
          onClick: () => act.remove(c.id),
        },
        tr("remove"),
      ),
    ),
    found && !found.ok ? unanswered(found.error, tr) : null,
  );
}

/** A server found on this computer, added in one press with its first model. */
export function foundRow(found: BrainFoundServer, tr: Tr, add: () => void): HTMLElement {
  const count = String(found.models.length);
  return h(
    "div",
    { class: "settings-row", "data-brain-found": found.url },
    h(
      "div",
      { class: "settings-row-label" },
      h("p", {}, tr("found", { name: found.name, url: found.url, count })),
    ),
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-outline", onClick: add },
        tr("addFound"),
      ),
    ),
  );
}

function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h(
    "label",
    { class: "connection-field" },
    h("span", {}, label),
    control,
    hint ? h("small", {}, hint) : null,
  );
}

/** Add connection: a preset fills the name and address; the rest is typed. */
export function addForm(
  tr: Tr,
  taken: readonly string[],
  models: readonly string[],
  save: (added: Added) => void,
): HTMLElement {
  const input = (name: string, type = "text") =>
    h("input", { class: "input", type, name, autocomplete: "off", spellcheck: "false" });
  const preset = h(
    "select",
    { class: "input desk-select", name: "preset", "aria-label": tr("kind") },
    PRESETS.map((p) => h("option", { value: p.id }, p.name || tr("other"))),
  ) as HTMLSelectElement;
  const model = h("input", {
    class: "input",
    type: "text",
    name: "model",
    list: "brain-models",
    autocomplete: "off",
    spellcheck: "false",
  });
  const form = h(
    "form",
    { class: "connection-form", "data-brain-add": "" },
    field(tr("kind"), preset),
    field(tr("name"), input("name")),
    field(tr("url"), input("url")),
    field(tr("key"), input("key", "password"), tr("keyHint")),
    field(tr("model"), model),
    h(
      "datalist",
      { id: "brain-models" },
      models.map((m) => h("option", { value: m })),
    ),
    field(tr("windowField"), input("window", "number"), tr("windowHint")),
    h(
      "label",
      { class: "connection-field" },
      h("input", { class: "desk-check", type: "checkbox", name: "images" }),
      h("span", {}, tr("images")),
    ),
    h("button", { type: "submit", class: "btn btn-xs btn-primary" }, tr("save")),
  ) as HTMLFormElement;
  const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value.trim();
  const fill = () => {
    const chosen = PRESETS.find((p) => p.id === preset.value);
    if (!chosen) return;
    (form.elements.namedItem("name") as HTMLInputElement).value = chosen.name;
    (form.elements.namedItem("url") as HTMLInputElement).value = chosen.url;
  };
  preset.addEventListener("change", fill);
  fill();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = value("name");
    const window = Number.parseInt(value("window"), 10);
    const images = (form.elements.namedItem("images") as HTMLInputElement).checked;
    const key = value("key");
    (form.elements.namedItem("key") as HTMLInputElement).value = "";
    save({
      connection: {
        id: idFor(name, taken),
        kind: "openai-compatible",
        name,
        url: value("url"),
        model: value("model"),
        ...(Number.isFinite(window) && window >= 1024 ? { window } : {}),
        ...(images ? { images } : {}),
      },
      ...(key ? { key } : {}),
    });
  });
  return h(
    "details",
    { class: "connection-add", "data-brain-add-open": "" },
    h("summary", {}, tr("add")),
    form,
  );
}
