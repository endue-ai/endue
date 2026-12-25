// The preview's stand-in for /_desk/app-sdk.js: defineUiApp and the parts of the context API
// Studio uses. proc.* runs the real curl through dev/serve.mjs, fs.* a folder of its own, store.*
// and the state live in localStorage, and everything the desk would ask the person is granted.
// `?scheme=light` picks the light theme, `?lang=` one of ko, ja, zh, fr, de (English by default), `?fresh` starts without saved state, `?brain=demo`
// answers brain.ask with the canned answers in dev/brain-demo.js (screenshots only).

const query = new URLSearchParams(location.search);
document.documentElement.dataset.scheme = query.get("scheme") ?? "dark";
if (query.get("scheme") === "light") {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/_dev/theme.css?id=desk.theme.light";
  document.head.append(link);
}
const PREFIX = "api-studio-preview:";
if (query.has("fresh"))
  for (const key of Object.keys(localStorage))
    if (key.startsWith(PREFIX)) localStorage.removeItem(key);

if (query.has("seed")) {
  // The example collection, its Local environment in use, and a password for it kept as a secret
  // (the store key is environments.js's hash of the collection's path).
  let h = 2166136261;
  for (const ch of "~/shop-api") h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const put = (/** @type {string} */ key, /** @type {unknown} */ value) =>
    localStorage.setItem(`${PREFIX}store:${key}`, JSON.stringify(value));
  put("collections", ["~/shop-api"]);
  put("active-envs", { "~/shop-api": "Local" });
  put(`secrets.${h.toString(36)}`, { Local: { password: "correct-horse-battery" } });
  put("globals", [{ key: "userAgent", value: "api-studio-preview" }]);
}
/** Folder pickers answer the preview's own folder unless a step sets another answer. */
/** @type {any} */ (window).__pick ??= (/** @type {any} */ p) =>
  p?.kind === "folders" ? "~" : undefined;

/** @type {Set<(event: unknown) => void>} */
const listeners = new Set();
const emit = (/** @type {unknown} */ event) => {
  for (const listener of listeners) listener(event);
};
/** @type {Map<string, { params: any, input: string, timer: ReturnType<typeof setTimeout> }>} */
const pending = new Map();
let next = 0;

/** Run a spawned curl once its stdin is closed (or at once when nothing is written). @param {string} procId */
async function start(procId) {
  const job = pending.get(procId);
  if (!job) return;
  pending.delete(procId);
  clearTimeout(job.timer);
  const response = await fetch("/_dev/spawn", {
    method: "POST",
    body: JSON.stringify({ command: job.params.command, args: job.params.args, input: job.input }),
  });
  const out = await response.json();
  if (out.stdout)
    emit({
      event: "proc.output",
      data: { procId, stream: "stdout", data: out.stdout, encoding: "base64" },
    });
  if (out.stderr)
    emit({
      event: "proc.output",
      data: { procId, stream: "stderr", data: out.stderr, encoding: "base64" },
    });
  emit({
    event: "proc.exit",
    data: { procId, code: out.code ?? undefined, signal: out.signal ? "kill" : undefined },
  });
}

const fail = (/** @type {string} */ code, /** @type {string} */ message) =>
  Object.assign(new Error(message), { code });

/** @param {string} method @param {any} params */
async function call(method, params) {
  if (method === "proc.spawn") {
    const procId = `p${++next}`;
    pending.set(procId, { params, input: "", timer: setTimeout(() => void start(procId), 400) });
    return { procId };
  }
  if (method === "proc.write") {
    const job = pending.get(params.procId);
    if (job) {
      job.input += params.data;
      if (params.close) void start(params.procId);
    }
    return {};
  }
  if (method === "proc.kill") {
    const job = pending.get(params.procId);
    if (job) {
      pending.delete(params.procId);
      emit({ event: "proc.exit", data: { procId: params.procId, signal: "kill" } });
    }
    return {};
  }
  if (method === "perm.request") return { granted: true };
  if (method === "store.get")
    return {
      value:
        JSON.parse(localStorage.getItem(`${PREFIX}store:${params.key}`) ?? "null") ?? undefined,
    };
  if (method === "store.set") {
    localStorage.setItem(`${PREFIX}store:${params.key}`, JSON.stringify(params.value));
    return {};
  }
  if (method.startsWith("fs.") && method !== "fs.watch") {
    const answer = await (
      await fetch("/_dev/fs", { method: "POST", body: JSON.stringify({ method, params }) })
    ).json();
    if (answer.error) throw fail(answer.error.code, answer.error.message);
    return answer.result;
  }
  if (method === "fs.watch") return { watchId: `w${++next}` };
  if (method === "dialog.open") {
    const path = /** @type {any} */ (window).__pick?.(params);
    return path ? { cancelled: false, paths: [path] } : { cancelled: true, paths: [] };
  }
  if (method === "dialog.save") {
    const path = /** @type {any} */ (window).__pickSave?.(params);
    return path ? { cancelled: false, path } : { cancelled: true };
  }
  if (method === "brain.ask") {
    const turnId = `t${++next}`;
    const { DEMO_ANSWERS } = await import("/_dev/brain-demo.js").catch(() => ({
      DEMO_ANSWERS: {},
    }));
    const answers = /** @type {any} */ (window).__brainAnswers ?? DEMO_ANSWERS;
    const answer = answers[params.tool?.name];
    setTimeout(() => {
      emit({ event: "brain.turn", data: { turnId, kind: "started" } });
      if (answer && query.get("brain") === "demo")
        setTimeout(
          () =>
            emit({ event: "brain.turn", data: { turnId, kind: "completed", structured: answer } }),
          900,
        );
      else
        emit({
          event: "brain.turn",
          data: { turnId, kind: "offline", text: "The preview has no brain." },
        });
    }, 0);
    return { turnId };
  }
  if (method === "ui.notify" || method === "log.write") return {};
  throw fail("unsupported", `${method} is not in the preview`);
}

const asked = query.get("lang") ?? "";
const language = ["ko", "ja", "zh", "fr", "de"].includes(asked) ? asked : "en";
document.documentElement.lang = language;

async function messages() {
  const load = async (/** @type {string} */ l) => (await fetch(`/messages/${l}.json`)).json();
  const catalogs = { en: await load("en"), [language]: await load(language) };
  const rules = new Intl.PluralRules(language);
  return {
    language: () => language,
    onChange: () => () => {},
    t: (/** @type {string} */ id, /** @type {any} */ params = {}) => {
      const entry = catalogs[language][id] ?? catalogs.en[id] ?? id;
      const text =
        typeof entry === "string"
          ? entry
          : (entry[rules.select(Number(params.count))] ?? entry.other);
      return text.replace(/\{(\w+)\}/g, (/** @type {string} */ _, /** @type {string} */ k) =>
        String(params[k] ?? ""),
      );
    },
  };
}

/** @type {Map<string, (args: unknown) => unknown>} */
const handlers = new Map();

/** The SDK's `untilRead`: commands wait until what the app keeps is read. @param {any} given */
export function untilRead(given) {
  /** @type {() => void} */
  let done = () => {};
  const reading = new Promise((resolve) => {
    done = () => resolve(undefined);
  });
  const on = (/** @type {string} */ name, /** @type {(...all: any[]) => unknown} */ handler) =>
    given.on(name, async (/** @type {any[]} */ ...all) => {
      await reading;
      return handler(...all);
    });
  return {
    commands: { ...given, on },
    async read(/** @type {() => unknown} */ load) {
      const kept = await load();
      done();
      return kept;
    },
  };
}

/** @param {{ mount(ctx: any): void }} app */
export async function defineUiApp(app) {
  const config = await (await fetch("/_dev/config")).json();
  /** @type {any} */ (window).__config = config;
  const stateKey = `${PREFIX}state`;
  let state = JSON.parse(localStorage.getItem(stateKey) ?? "null") ?? undefined;
  /** @type {Set<(change: any) => void>} */
  const settingListeners = new Set();
  app.mount({
    messages: await messages(),
    appId: "endue.api-studio",
    instance: "endue.api-studio",
    bridge: {
      call,
      onEvent: (/** @type {any} */ l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    state: {
      get: () => state,
      set: (/** @type {unknown} */ value) => {
        state = value;
        localStorage.setItem(stateKey, JSON.stringify(value));
      },
    },
    settings: {
      get: async (/** @type {string} */ key) =>
        JSON.parse(localStorage.getItem(`${PREFIX}setting:${key}`) ?? "null") ?? undefined,
      set: async (/** @type {string} */ key, /** @type {unknown} */ value) => {
        localStorage.setItem(`${PREFIX}setting:${key}`, JSON.stringify(value));
        for (const l of settingListeners) l({ key, value, owner: "endue.api-studio" });
      },
      onChange: (/** @type {(change: any) => void} */ l) => {
        settingListeners.add(l);
        return () => settingListeners.delete(l);
      },
    },
    commands: {
      on: (/** @type {string} */ name, /** @type {any} */ handler) => handlers.set(name, handler),
      run: async (/** @type {string} */ id) => {
        throw fail("unknown_command", `${id} is not in the preview`);
      },
      list: async () => [],
    },
    theme: { get: () => undefined, on: () => () => {} },
    surface: { show() {}, hide() {}, onUnload: () => () => {}, restored: undefined },
  });
  /** @type {any} */ (window).__commands = handlers;
}
