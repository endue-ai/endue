// Text for the brain with its secrets hidden: a private key block, a cloud or service token, who
// signs in where in an address, and the value after a name that says it is secret (password, token,
// api key, a sign-in header or a cookie...) become ***. What the text says around them stays, so the
// brain can still read a diff or a log. Each pattern is bounded: a program's log is as long and as
// odd as the program likes. Pure.
//
// Docker and Git each hold this file, since an app's page loads its own folder's scripts only; a
// change to one is a change to both (scripts/app-copies.test.mjs).

const BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu;
const TOKENS = [
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bAIza[0-9A-Za-z_-]{35}/gu,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/gu,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/gu,
  /\bglpat-[A-Za-z0-9_-]{20,}/gu,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/gu,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/gu,
  /\bsk-[A-Za-z0-9_-]{20,}\b/gu,
  /\beyJ[A-Za-z0-9_-]{8,4000}\.eyJ[A-Za-z0-9_-]{8,8000}\.[A-Za-z0-9_-]{8,}\b/gu,
];
/** Who signs in, and with what: `postgres://app:pw@host`, `redis://:pw@host`. */
const ADDRESS = /\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/:@]*:[^\s/@]+@/giu;
/** What a sign-in header or a cookie carries, and a bearer's token wherever it is. */
const HEADERS = [
  /\b((?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:[a-z]+[^\S\n]+)?)[^\s"',;]{4,}/giu,
  /\b((?:set-)?cookie["']?\s*:\s*["']?)[^\n"']{4,}/giu,
  /\b(bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/giu,
];
/** A name that says its value is secret, and the value: all of it where it is in quotes. */
const NAMED =
  /\b([A-Za-z0-9_]{0,60}?(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|auth(?!or)|credential)[A-Za-z0-9_]{0,60})(["']?\s*[:=]\s*)(?:(["'])(?:(?!\3)[^\n]){4,}|(?!(?:bearer|basic)\s)[^\s"',;]{4,})/giu;

/** `text` with what looks like a secret replaced by ***. @param {string} text */
export function masked(text) {
  let out = text.replace(BLOCK, "[a private key]").replace(ADDRESS, "$1***@");
  for (const token of TOKENS) out = out.replace(token, "***");
  for (const header of HEADERS) out = out.replace(header, "$1***");
  return out.replace(NAMED, (_, name, between, quote = "") => `${name}${between}${quote}***`);
}
