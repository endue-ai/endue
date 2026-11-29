// The secrets a command line can hold, replaced before anything leaves the library: the value after
// an option whose name is a secret's, the value of a NAME=value with such a name, the user info of a
// URL, and the value of a header that is a credential.

const HIDDEN = "•••";
const SECRET = /token|secret|password|passwd|key|auth|credential/i;
const OPTION = /^--?[^-=][^=]*$/;
/** A header that is one wherever it stands: `Authorization`, `Cookie`, `X-Api-Key`. */
const HEADER = /(?:authorization|cookie|\bx-[\w-]+)["']?$/i;
/** What hands a program a header. After it, any secret's name is a header's. */
const HEADER_OPTION = /^(?:-H|--?headers?)$/;
/** What ends a header's value. It may be several words: ps drops the quotes around them. */
const AFTER_HEADER = /^-|:\/\//;
/** At the start of what follows a URL's `://`: everything up to the host. */
const USER_INFO = /^[^/?#]*@/;
/** What ends the name before an `=`: an earlier `=`, and what parts a path, a URL or a list. */
const BEFORE_NAME = /[=/?&,;:@#]/;

/** Where the value of the first secret-named `NAME=` of a word starts, or -1. */
function valueStart(word) {
  let name = 0;
  for (let at = 0; at < word.length; at += 1) {
    if (word[at] === "=" && at + 1 < word.length && SECRET.test(word.slice(name, at))) {
      return at + 1;
    }
    if (BEFORE_NAME.test(word[at])) name = at + 1;
  }
  return -1;
}

/**
 * Where the value of the credential header a word starts with begins, or 0 when it starts with none.
 * @param {string} word
 * @param {boolean} handed whether the word before it hands over a header
 */
function headerEnd(word, handed) {
  const colon = word.indexOf(":");
  if (colon < 1 || word.startsWith("://", colon)) return 0;
  const name = word.slice(0, colon);
  if (!SECRET.test(name) && !/cookie/i.test(name)) return 0;
  return handed || HEADER.test(name) ? colon + 1 : 0;
}

/** One word that is no option's value. */
function maskWord(word) {
  const [before = "", ...urls] = word.split("://");
  const masked = urls.filter((url) => USER_INFO.test(url)).length;
  const text = [before, ...urls.map((url) => url.replace(USER_INFO, `${HIDDEN}@`))].join("://");
  const start = valueStart(text);
  if (start < 0) return { text, masked };
  const head = text.slice(0, start);
  // What the URLs after the name hid is part of its one value.
  return { text: head + HIDDEN, masked: head.split(`://${HIDDEN}@`).length };
}

/**
 * A command line with its secrets replaced, and how many were. Its spacing stays as it was.
 * @param {string} text
 * @returns {{ command: string, masked: number }}
 */
export function maskCommand(text) {
  let masked = 0;
  let value = false;
  let handed = false;
  /** Whether the next word starts a header's value, may go on with it, or neither. */
  let header = "";
  const parts = text.split(/(\s+)/).map((part, at) => {
    if (at % 2 === 1 || part === "") return part;
    if (header === "starts" || (header === "goes on" && !AFTER_HEADER.test(part))) {
      if (header === "starts") masked += 1;
      header = "goes on";
      return HIDDEN;
    }
    const end = headerEnd(part, handed);
    handed = HEADER_OPTION.test(part);
    header = "";
    // Before the option's value: a header that is one has more words to hide than that one.
    if (end > 0) {
      value = false;
      header = end < part.length ? "goes on" : "starts";
      if (header === "starts") return part;
      masked += 1;
      return part.slice(0, end) + HIDDEN;
    }
    const hidden = value;
    // A value that looks like such an option may be one (`--auth --token x`): both values are hidden.
    value = OPTION.test(part) && SECRET.test(part);
    if (hidden) {
      masked += 1;
      return HIDDEN;
    }
    const one = maskWord(part);
    masked += one.masked;
    return one.text;
  });
  return { command: parts.join(""), masked };
}
