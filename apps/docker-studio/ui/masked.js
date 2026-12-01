// Text for the brain with its secrets hidden: a private key block, a cloud or service token, and the
// value after a name that says it is secret (password, token, api key...) become ***. What the text
// says around them stays, so the brain can still read a diff or a log. Pure.

const BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu;
const TOKENS = [
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/gu,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/gu,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/gu,
  /\bsk-[A-Za-z0-9_-]{20,}\b/gu,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu,
];
const NAMED =
  /\b((?:[A-Za-z0-9_]*?)(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|auth|credential)[A-Za-z0-9_]*)(["']?\s*[:=]\s*["']?)([^\s"',;]{4,})/giu;

/** `text` with what looks like a secret replaced by ***. @param {string} text */
export function masked(text) {
  let out = text.replace(BLOCK, "[a private key]");
  for (const token of TOKENS) out = out.replace(token, "***");
  return out.replace(NAMED, (_, name, between) => `${name}${between}***`);
}
