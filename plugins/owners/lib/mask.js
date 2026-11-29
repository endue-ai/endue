// The secrets a command line can hold, replaced before anything leaves the library: the value after
// an option whose name is a secret's, the value of a NAME=value with such a name, and the user info
// of a URL.

const HIDDEN = "•••";
const SECRET = /token|secret|password|passwd|key|auth|credential/i;
const OPTION = /^--?[^-=][^=]*$/;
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
  const parts = text.split(/(\s+)/).map((part, at) => {
    if (at % 2 === 1 || part === "") return part;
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
