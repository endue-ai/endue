import { expect, it } from "vitest";
import { whyOf } from "../ui/formats/errors.js";
import { explain, unreadable } from "../ui/formats/explain.js";
import { catalogs, words } from "./harness";

it.each([
  ["The 7z start header is damaged.", "damaged"],
  ["The LZMA stream ends early.", "damaged"],
  [
    "The comic's pages are encrypted, and the reader opens no password-protected archives.",
    "encrypted",
  ],
  ["RAR's encrypted headers: not even the names can be listed.", "encrypted"],
  [
    "It needs a 1 GB dictionary, more memory than the desk gives an archive: not extracted.",
    "unsupported",
  ],
  ["The compression method 99 is not supported.", "unsupported"],
  ["The decoder stopped.", "decoder"],
  ["something nobody foresaw", "damaged"],
])("%s is worded as %s", (sentence, code) => {
  expect(explain(new Error(sentence))).toEqual({ code, detail: sentence });
});

it("a library's sentence becomes the app's words, with the sentence kept in English as the problem", () => {
  const sentence = "The 7z start header is damaged.";
  const more = unreadable(new Error(sentence), "CB7 comic");
  expect(more).toEqual({
    format: "CB7 comic",
    code: "damaged",
    facts: [{ label: "Problem", value: sentence }],
  });
  expect(whyOf({ why: sentence, code: more.code })).toBe(words("why.damaged"));
  for (const code of ["damaged", "encrypted", "unsupported", "decoder"])
    for (const language of ["ko", "ja", "zh", "fr", "de"] as const)
      expect(catalogs[language][`why.${code}`], `${language} ${code}`).toBeTruthy();
});
