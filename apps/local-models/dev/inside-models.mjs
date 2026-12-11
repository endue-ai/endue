// The three model files Inside's tests read, header and tensor table only (no tensor data): a small
// model, one with 96 blocks, and one whose tensors mix quantisation types, with a tensor that fits no
// part. `node apps/local-models/dev/inside-models.mjs` writes them to tests/fixtures/inside/ again.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tensorBytes } from "../ui/inside/ggml.js";
import { ggufTableBytes, modelMeta } from "./gguf-write.mjs";

const T = { F32: 0, Q8_0: 8, Q4_K: 12, Q6_K: 14, IQ4_XS: 23 };

/**
 * @typedef {{ arch: string, name: string, sizeLabel: string, fileType: number, layers: number,
 *   embd: number, heads: number, kvHeads: number, ff: number, vocab: number }} Spec
 * @typedef {(name: string, block: number) => number} TypeOf ggml's type for a tensor.
 */

/** @param {Spec} m @param {TypeOf} typeOf @param {{ qkNorm?: boolean, extra?: boolean }} [o] */
function tensorsOf(m, typeOf, o = {}) {
  const kv = (m.embd / m.heads) * m.kvHeads;
  const head = m.embd / m.heads;
  /** @type {[string, number[], number][]} */
  const list = [["token_embd.weight", [m.embd, m.vocab], -1]];
  for (let b = 0; b < m.layers; b++) {
    const at = (/** @type {string} */ n) => `blk.${b}.${n}.weight`;
    list.push(
      [at("attn_norm"), [m.embd], b],
      [at("attn_q"), [m.embd, m.embd], b],
      [at("attn_k"), [m.embd, kv], b],
      [at("attn_v"), [m.embd, kv], b],
      [at("attn_output"), [m.embd, m.embd], b],
      ...(o.qkNorm
        ? /** @type {[string, number[], number][]} */ ([
            [at("attn_q_norm"), [head], b],
            [at("attn_k_norm"), [head], b],
          ])
        : []),
      [at("ffn_norm"), [m.embd], b],
      [at("ffn_gate"), [m.embd, m.ff], b],
      [at("ffn_up"), [m.embd, m.ff], b],
      [at("ffn_down"), [m.ff, m.embd], b],
    );
  }
  list.push(["output_norm.weight", [m.embd], -1], ["output.weight", [m.embd, m.vocab], -1]);
  // Five values take 20 bytes: the next tensor starts after 12 bytes of padding.
  if (o.extra) list.splice(1, 0, ["rope_freqs.weight", [5], -1]);
  return list.map(([name, shape, block]) => {
    const type = /norm|rope/.test(name) ? T.F32 : typeOf(name, block);
    const bytes = tensorBytes(shape, type);
    if (bytes === undefined) throw new Error(`${name} is not whole blocks`);
    return { name, shape, type, bytes };
  });
}

/** @param {Spec} m */
const metaOf = (m) => ({
  ...modelMeta({ ...m, ctx: 4096 }),
  [`${m.arch}.feed_forward_length`]: m.ff,
  "tokenizer.ggml.tokens": Array.from({ length: m.vocab }, (_, i) => `t${i}`),
});

/** @typedef {"small" | "blocks-96" | "mixed"} InsideName */

/** @type {Record<InsideName, Spec>} */
export const INSIDE_SPECS = {
  small: {
    arch: "llama",
    name: "Tiny Llama",
    sizeLabel: "8M",
    fileType: 7,
    layers: 4,
    embd: 256,
    heads: 8,
    kvHeads: 2,
    ff: 768,
    vocab: 512,
  },
  "blocks-96": {
    arch: "llama",
    name: "Deep Ninety-six",
    sizeLabel: "300M",
    fileType: 15,
    layers: 96,
    embd: 512,
    heads: 8,
    kvHeads: 8,
    ff: 1536,
    vocab: 1024,
  },
  mixed: {
    arch: "qwen3",
    name: "Mixed Qwen",
    sizeLabel: "20M",
    fileType: 15,
    layers: 8,
    embd: 256,
    heads: 8,
    kvHeads: 2,
    ff: 768,
    vocab: 512,
  },
};

/** A deep model's file with `layers` blocks, typed as `blocks-96.gguf` is. @param {Spec} spec */
export const deepFile = (spec) =>
  ggufTableBytes(
    metaOf(spec),
    tensorsOf(spec, (name) => (name === "output.weight" ? T.Q6_K : T.Q4_K)),
  );

/** The three files' bytes, by name. @returns {Record<InsideName, Buffer>} */
export function insideFiles() {
  const { small, mixed } = INSIDE_SPECS;
  return {
    small: ggufTableBytes(
      metaOf(small),
      tensorsOf(small, () => T.Q8_0),
    ),
    "blocks-96": deepFile(INSIDE_SPECS["blocks-96"]),
    mixed: ggufTableBytes(
      metaOf(mixed),
      tensorsOf(
        mixed,
        (name, block) => {
          if (name === "token_embd.weight") return T.Q8_0;
          if (/attn_v|ffn_down|^output/.test(name)) return T.Q6_K;
          if (/ffn_(gate|up)/.test(name) && block % 2 === 0) return T.IQ4_XS;
          return T.Q4_K;
        },
        { qkNorm: true, extra: true },
      ),
    ),
  };
}

export const INSIDE_FIXTURES = join(import.meta.dirname, "../tests/fixtures/inside");

if (process.argv[1] === import.meta.filename) {
  mkdirSync(INSIDE_FIXTURES, { recursive: true });
  for (const [name, bytes] of Object.entries(insideFiles()))
    writeFileSync(join(INSIDE_FIXTURES, `${name}.gguf`), bytes);
}
