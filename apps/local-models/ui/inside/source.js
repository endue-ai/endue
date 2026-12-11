// Which models Inside can show and where each one's scene comes from: a model file on this computer
// (a library file, the file a built-in engine runs, or the file a llama.cpp server names in /props
// when this computer can read it), its tensor table read in ranged chunks; else what its server
// states of it. Nothing is guessed from a model's name.
import { fetchJson } from "../http.js";
import { modelKey } from "../models.js";
import { fromBase64 } from "../net.js";
import { showModel } from "../ollama.js";
import { sceneOf } from "./parts.js";
import { sceneStated, statedByOllama, statedByOpenai } from "./stated.js";
import { readTable, roomsOf } from "./tensors.js";

/**
 * @typedef {import("../state.js").State} State
 * @typedef {import("../models.js").Model} Model
 * @typedef {import("../servers.js").Server} Server
 * @typedef {{
 *   key: string,
 *   name: string,
 *   loaded: boolean,
 *   path?: string,
 *   model?: Model,
 *   server?: Server,
 * }} Choice A model to look inside: `key` is the model's, or `file|<path>` for a file not loaded.
 */

const SPLIT = /-(\d{5})-of-(\d{5})\.gguf$/i;

/** The models loaded now, then the library's files. @param {Pick<State, "models" | "servers" | "engines" | "local">} s @returns {Choice[]} */
export function choicesOf({ models, servers, engines, local }) {
  /** @type {Choice[]} */
  const out = [];
  const used = new Set();
  for (const model of models.filter((m) => m.loaded && !m.caps.includes("embedding"))) {
    const server = servers.find((x) => x.id === model.serverId);
    const path = engines.find((e) => e.id === model.serverId)?.path;
    if (path) used.add(path);
    out.push({ key: modelKey(model), name: model.name, loaded: true, path, model, server });
  }
  for (const file of local)
    if (!used.has(file.path) && !file.error && file.info?.arch !== "clip")
      out.push({ key: `file|${file.path}`, name: file.name, loaded: false, path: file.path });
  return out;
}

/** @param {import("../net.js").Bridge} bridge @param {string} path @returns {import("../gguf.js").ReadAt} */
const readerOf = (bridge, path) => async (offset, length) => {
  const answer = await bridge.call("fs.read", {
    path,
    offset,
    length,
    encoding: "base64",
    scope: { permission: "fs:read", paths: [path] },
  });
  return fromBase64(answer.content);
};

/**
 * A file's table, every part of a split file read and joined.
 * @param {import("../net.js").Bridge} bridge @param {string} path
 * @returns {Promise<import("./tensors.js").Table & { rooms?: Map<any, number> }>}
 */
export async function tableOf(bridge, path) {
  const split = SPLIT.exec(path);
  const paths = split
    ? Array.from({ length: Number(split[2]) }, (_, i) =>
        path.replace(SPLIT, `-${String(i + 1).padStart(5, "0")}-of-${split[2]}.gguf`),
      )
    : [path];
  const tables = [];
  for (const p of paths) tables.push(await readTable(readerOf(bridge, p)));
  if (tables.length === 1) return tables[0];
  const [first] = tables;
  return {
    ...first,
    header: { ...first.header, tensors: tables.reduce((n, t) => n + t.header.tensors, 0) },
    tensors: tables.flatMap((t) => t.tensors),
    dataSize: tables.reduce((n, t) => n + t.dataSize, 0),
    rooms: new Map(tables.flatMap((t) => [...roomsOf(t)])),
  };
}

/** The model file a llama.cpp server names, when it is one this computer can read. @param {any} sockets @param {Server} server */
async function servedFile(sockets, server) {
  const props = await fetchJson(sockets, `${server.baseUrl}/props`, { timeoutMs: 1500 }).catch(
    () => undefined,
  );
  return typeof props?.model_path === "string" && props.model_path.endsWith(".gguf")
    ? props.model_path
    : undefined;
}

/**
 * The scene of a choice.
 * @param {Choice} choice
 * @param {{ bridge: import("../net.js").Bridge, sockets: any }} deps
 * @returns {Promise<import("./parts.js").Scene>}
 */
export async function sceneFor(choice, { bridge, sockets }) {
  const { server, model } = choice;
  let path = choice.path;
  if (!path && server && server.kind !== "ollama") path = await servedFile(sockets, server);
  if (path) {
    const table = await tableOf(bridge, path).catch((e) => {
      if (choice.path) throw e;
      return undefined;
    });
    if (table) return sceneOf(table, choice.name);
  }
  if (!server || !model) throw new Error("Nothing describes this model");
  if (server.kind === "ollama") {
    const shown = await showModel(sockets, server, model.id);
    return sceneStated(statedByOllama(shown.info ?? {}), choice.name);
  }
  const list = await fetchJson(sockets, `${server.baseUrl}/v1/models`, {
    headers: server.apiKey ? { authorization: `Bearer ${server.apiKey}` } : {},
  });
  const entry = (list?.data ?? []).find((/** @type {any} */ m) => m.id === model.id);
  return sceneStated(statedByOpenai(entry?.meta ?? {}), choice.name);
}
