// The scene of a model this computer has no file for, from what its server says of it and nothing
// else: Ollama's model_info (block count, heads, widths), or the meta of an OpenAI-compatible
// server's /v1/models (llama.cpp's says the vocabulary and the embedding width). A part the server
// does not state is drawn as an outline, and no part is given bytes, which no server states.
import { BLOCK_KINDS, partId, scaleParts } from "./parts.js";

/**
 * @typedef {import("./parts.js").Part} Part
 * @typedef {import("./parts.js").PartKind} PartKind
 * @typedef {{
 *   arch?: string,
 *   blocks?: number,
 *   heads?: number,
 *   embd?: number,
 *   ff?: number,
 *   vocab?: number,
 *   ctx?: number,
 * }} Stated What a server says of a model's shape.
 */

/** @param {unknown} v */
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);

/** What Ollama's /api/show says, from its model_info. @param {Record<string, unknown>} info @returns {Stated} */
export function statedByOllama(info) {
  const arch = typeof info["general.architecture"] === "string" ? info["general.architecture"] : "";
  const tokens = info["tokenizer.ggml.tokens"];
  return {
    arch,
    blocks: num(info[`${arch}.block_count`]),
    heads: num(info[`${arch}.attention.head_count`]),
    embd: num(info[`${arch}.embedding_length`]),
    ff: num(info[`${arch}.feed_forward_length`]),
    vocab: num(info[`${arch}.vocab_size`]) ?? (Array.isArray(tokens) ? tokens.length : undefined),
    ctx: num(info[`${arch}.context_length`]),
  };
}

/** What an OpenAI-compatible server's /v1/models says of a model, from its meta. @param {Record<string, unknown>} meta @returns {Stated} */
export const statedByOpenai = (meta) => ({
  embd: num(meta.n_embd),
  vocab: num(meta.n_vocab),
  ctx: num(meta.n_ctx_train),
});

/**
 * @param {Stated} s @param {string} name
 * @returns {import("./parts.js").Scene}
 */
export function sceneStated(s, name) {
  /** @type {Part[]} */
  const parts = [];
  /** @param {PartKind} kind @param {number | undefined} block @param {[string, number | undefined][]} facts @param {Partial<Part>} [more] */
  const add = (kind, block, facts, more = {}) => {
    const known = /** @type {[string, number][]} */ (facts.filter(([, v]) => v !== undefined));
    parts.push({
      id: partId(kind, block),
      kind,
      ...(block === undefined ? {} : { block }),
      tensors: [],
      stated: known.length > 0 && known.length === facts.length,
      facts: known,
      extent: 0,
      ...more,
    });
  };
  add("embedding", undefined, [
    ["inside.fact.width", s.embd],
    ["inside.fact.vocab", s.vocab],
  ]);
  // Without a block count there is one block, an outline, to say the stack is not known.
  const blocks = s.blocks ?? 1;
  for (let b = 0; b < blocks; b++)
    for (const kind of BLOCK_KINDS) {
      // A server states no norm, and nothing of a block when it does not state how many.
      const facts = /** @type {[string, number | undefined][]} */ (
        !s.blocks
          ? []
          : kind === "attention"
            ? [["inside.fact.heads", s.heads]]
            : kind === "ffn"
              ? [["inside.fact.ffWidth", s.ff]]
              : []
      );
      add(
        kind,
        s.blocks ? b : undefined,
        facts,
        kind === "attention" && s.blocks ? { heads: s.heads } : {},
      );
    }
  add("output", undefined, [
    ["inside.fact.width", s.embd],
    ["inside.fact.vocab", s.vocab],
  ]);
  return {
    source: "server",
    name,
    arch: s.arch ?? "",
    parts: scaleParts(parts),
    blocks: s.blocks ?? 0,
    heads: s.heads,
    ctx: s.ctx,
    types: [],
  };
}
