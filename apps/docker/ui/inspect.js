// `docker container inspect` (the Engine API's ContainerJSON) as the sections the detail view shows:
// overview, state and health, ports, mounts, networks, environment, labels and limits. Values that
// look like secrets are masked unless the person asked to see them. Reading never throws.

import { t } from "./words.js";

/**
 * A text the page words when it draws: a message with its params, a literal, or parts joined.
 * The English `label` and `value` of a field stay what an agent reads.
 * @typedef {string | { id: string, params?: Record<string, string | number> }
 *   | { join: string, parts: Spec[] }} Spec
 * @typedef {{ id?: string, label: string, value: string, masked?: boolean, labelWord?: Spec,
 *   word?: Spec }} Field
 * @typedef {{ id: string, title: string, fields: Field[] }} Section
 * @typedef {{ id: string, name: string, image: string, state: string, sections: Section[] }} Detail
 */

/** A spec in the desk's language. @param {Spec} spec @returns {string} */
export function say(spec) {
  if (typeof spec === "string") return spec;
  if ("join" in spec) return spec.parts.map(say).join(spec.join);
  return t(spec.id, spec.params);
}

/** A section's title in the desk's language. */
export const sectionTitle = (/** @type {Section} */ section) => t(`inspect.section.${section.id}`);

/** A field's label: fixed ones are words, the rest (variables, labels, ports) are data. */
export const fieldLabel = (/** @type {Field} */ f) =>
  f.labelWord ? say(f.labelWord) : f.id ? t(`inspect.field.${f.id}`) : f.label;

/** A field's value, worded when it is a sentence of the app's. */
export const fieldValue = (/** @type {Field} */ f) => (f.word ? say(f.word) : f.value);

/** Environment keys whose values are hidden by default. */
const SECRET = /pass|secret|token|key|credential|auth|private|salt|cookie|session|dsn|cert/i;

const obj = (/** @type {unknown} */ value) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? /** @type {Record<string, any>} */ (value)
    : {};
const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? value : []);
const str = (/** @type {unknown} */ value) =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

/** A zero time ("0001-01-01T00:00:00Z") means never. */
const when = (/** @type {unknown} */ value) => {
  const text = str(value);
  return text === "" || text.startsWith("0001-") ? "" : text;
};

/** Bytes as people read them: 512 MiB, 2 GiB. */
export function bytes(/** @type {number} */ n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${units[unit]}`;
}

/** A command as one line, each part quoted when it has a space. */
const argv = (/** @type {unknown} */ value) =>
  list(value)
    .map((part) => (/\s/.test(str(part)) ? JSON.stringify(str(part)) : str(part)))
    .join(" ");

const FIELD_IDS = /** @type {Record<string, string>} */ ({
  Id: "id",
  Image: "image",
  "Image id": "imageId",
  Created: "created",
  Command: "command",
  Entrypoint: "entrypoint",
  "Working dir": "workdir",
  User: "user",
  "Restart policy": "restartPolicy",
  Restarts: "restarts",
  Platform: "platform",
  Status: "status",
  Health: "health",
  Started: "started",
  Finished: "finished",
  "Exit code": "exitCode",
  "Out of memory": "outOfMemory",
  Error: "error",
  "Process id": "processId",
  Memory: "memory",
  "Memory + swap": "memorySwap",
  CPUs: "cpus",
  "CPU shares": "cpuShares",
  Processes: "processes",
  Privileged: "privileged",
  "Read-only root": "readOnlyRoot",
  "Network mode": "networkMode",
});

/** Keep only fields with a value; each is known by its id, and `words` say the sentences. */
const fields = (
  /** @type {Array<[string, string]>} */ pairs,
  /** @type {Record<string, Spec>} */ words = {},
) =>
  pairs
    .filter(([, value]) => value !== "")
    .map(([label, value]) => ({
      id: FIELD_IDS[label] ?? "",
      label,
      value,
      ...(words[label] ? { word: words[label] } : {}),
    }));

/**
 * @param {unknown} json One element of `docker container inspect`'s array.
 * @param {{ reveal?: boolean }} [options] `reveal` shows every environment value.
 * @returns {Detail}
 */
export function inspectModel(json, options = {}) {
  const c = obj(json);
  const config = obj(c.Config);
  const state = obj(c.State);
  const host = obj(c.HostConfig);
  const health = obj(state.Health);
  const restart = obj(host.RestartPolicy);
  const name = str(c.Name).replace(/^\//, "");

  /** @type {Section[]} */
  const sections = [];
  const add = (/** @type {string} */ id, /** @type {string} */ title, /** @type {Field[]} */ f) => {
    if (f.length > 0) sections.push({ id, title, fields: f });
  };

  const policy = str(restart.Name);
  const retries = Number(restart.MaximumRetryCount) || 0;
  add(
    "overview",
    "Overview",
    fields([
      ["Id", str(c.Id)],
      ["Image", str(config.Image)],
      ["Image id", str(c.Image)],
      ["Created", when(c.Created)],
      ["Command", argv(config.Cmd)],
      ["Entrypoint", argv(config.Entrypoint)],
      ["Working dir", str(config.WorkingDir)],
      ["User", str(config.User)],
      ["Restart policy", policy && policy !== "no" && retries ? `${policy}:${retries}` : policy],
      ["Restarts", c.RestartCount ? str(c.RestartCount) : ""],
      ["Platform", str(c.Platform)],
    ]),
  );

  const log = list(health.Log).slice(-5);
  add("state", "State", [
    ...fields(
      [
        ["Status", str(state.Status)],
        ["Health", str(health.Status)],
        ["Started", when(state.StartedAt)],
        ["Finished", state.Running ? "" : when(state.FinishedAt)],
        ["Exit code", state.Running || !when(state.FinishedAt) ? "" : str(state.ExitCode)],
        ["Out of memory", state.OOMKilled ? "yes, it was killed" : ""],
        ["Error", str(state.Error)],
        ["Process id", state.Pid ? str(state.Pid) : ""],
      ],
      { "Out of memory": { id: "inspect.oomKilled" } },
    ),
    ...log.map((entry) => {
      const start = when(obj(entry).Start) || "";
      const code = str(obj(entry).ExitCode);
      const output = str(obj(entry).Output).trim().slice(0, 200);
      return {
        label: `Check ${start}`.trim(),
        value: `exit ${code}: ${output}`,
        labelWord: start
          ? { id: "inspect.check", params: { time: start } }
          : { id: "inspect.checkBare" },
        word: { id: "inspect.checkExit", params: { code, output } },
      };
    }),
  ]);

  /** @type {Field[]} */
  const ports = [];
  for (const [inside, bindings] of Object.entries(obj(obj(c.NetworkSettings).Ports))) {
    const published = list(bindings).map((b) => {
      const ip = str(obj(b).HostIp);
      return `${ip && ip !== "0.0.0.0" && ip !== "::" ? `${ip}:` : ""}${str(obj(b).HostPort)}`;
    });
    const shown = [...new Set(published)].join(", ");
    ports.push({
      label: inside,
      value: shown || "not published",
      ...(shown ? {} : { word: { id: "pane.notPublished" } }),
    });
  }
  add("ports", "Ports", ports);

  add(
    "mounts",
    "Mounts",
    list(c.Mounts).map((m) => {
      const mount = obj(m);
      const source = str(mount.Name) || str(mount.Source);
      const what = `${str(mount.Type)} ${source}`.trim();
      return {
        label: str(mount.Destination),
        value: `${what}${mount.RW === false ? " (read-only)" : ""}`.trim(),
        ...(mount.RW === false ? { word: { id: "inspect.readOnlyMount", params: { what } } } : {}),
      };
    }),
  );

  add(
    "networks",
    "Networks",
    Object.entries(obj(obj(c.NetworkSettings).Networks)).map(([net, value]) => {
      const n = obj(value);
      const ip = str(n.IPAddress);
      const parts = [
        ip ? `${ip}/${str(n.IPPrefixLen)}` : "",
        str(n.Gateway) && `via ${str(n.Gateway)}`,
      ];
      const aliases = list(n.Aliases).map(str).filter(Boolean);
      if (aliases.length) parts.push(`aliases ${aliases.join(", ")}`);
      /** @type {Spec[]} */
      const said = [];
      if (ip) said.push(`${ip}/${str(n.IPPrefixLen)}`);
      if (str(n.Gateway)) said.push({ id: "inspect.via", params: { gateway: str(n.Gateway) } });
      if (aliases.length)
        said.push({ id: "inspect.aliases", params: { list: aliases.join(", ") } });
      return {
        label: net,
        value: parts.filter(Boolean).join(" · ") || "attached",
        word: said.length ? { join: " · ", parts: said } : { id: "inspect.attached" },
      };
    }),
  );

  add(
    "env",
    "Environment",
    list(config.Env).map((entry) => {
      const text = str(entry);
      const eq = text.indexOf("=");
      const key = eq < 0 ? text : text.slice(0, eq);
      const value = eq < 0 ? "" : text.slice(eq + 1);
      const masked = !options.reveal && SECRET.test(key) && value !== "";
      return { label: key, value: masked ? "••••••" : value, ...(masked ? { masked } : {}) };
    }),
  );

  add(
    "labels",
    "Labels",
    Object.entries(obj(config.Labels))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value: str(value) })),
  );

  const cpus = Number(host.NanoCpus) / 1e9;
  add(
    "limits",
    "Limits",
    fields(
      [
        ["Memory", bytes(Number(host.Memory))],
        ["Memory + swap", bytes(Number(host.MemorySwap))],
        ["CPUs", cpus > 0 ? String(cpus) : ""],
        ["CPU shares", host.CpuShares ? str(host.CpuShares) : ""],
        ["Processes", Number(host.PidsLimit) > 0 ? str(host.PidsLimit) : ""],
        ["Privileged", host.Privileged ? "yes" : ""],
        ["Read-only root", host.ReadonlyRootfs ? "yes" : ""],
        ["Network mode", str(host.NetworkMode)],
      ],
      { Privileged: { id: "common.yes" }, "Read-only root": { id: "common.yes" } },
    ),
  );

  return { id: str(c.Id), name, image: str(config.Image), state: str(state.Status), sections };
}

/** `docker container inspect` output as its first element, or undefined when it is not JSON. */
export function firstOf(/** @type {string} */ stdout) {
  try {
    const all = JSON.parse(stdout);
    return Array.isArray(all) ? all[0] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What the detail pane's Ports and Inspect tabs show beyond the sections: the published ports as
 * bindings (each a link when it opens), the Compose project, the health, and the whole JSON with
 * the environment masked as the Environment section masks it.
 * @param {unknown} json
 * @param {{ reveal?: boolean }} [options]
 * @returns {{ ports: import("./parse-list.js").Port[], project: string, health: string, json: unknown }}
 */
export function detailExtras(json, options = {}) {
  const c = obj(json);
  /** @type {import("./parse-list.js").Port[]} */
  const ports = [];
  const seen = new Set();
  for (const [inside, bindings] of Object.entries(obj(obj(c.NetworkSettings).Ports))) {
    const [container = "", proto = "tcp"] = inside.split("/");
    const bound = list(bindings).map((b) => ({
      ip: str(obj(b).HostIp),
      host: str(obj(b).HostPort),
    }));
    for (const { ip, host } of bound.length ? bound : [{ ip: "", host: "" }]) {
      const key = `${host}->${container}/${proto}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ports.push({ ip, host, container, proto });
    }
  }
  const config = obj(c.Config);
  const env = list(config.Env).map((entry) => {
    const text = str(entry);
    const eq = text.indexOf("=");
    const key = eq < 0 ? text : text.slice(0, eq);
    const secret = !options.reveal && eq > 0 && eq < text.length - 1 && SECRET.test(key);
    return secret ? `${key}=••••••` : text;
  });
  return {
    ports,
    project: str(obj(config.Labels)["com.docker.compose.project"]),
    health: str(obj(obj(c.State).Health).Status),
    json: Object.keys(c).length ? { ...c, Config: { ...config, Env: env } } : json,
  };
}
