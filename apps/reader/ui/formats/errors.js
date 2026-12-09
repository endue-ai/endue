// The two ways a file does not open as a book: it cannot be shown (the details view says why), or
// it is locked and waits for its password.
import { t } from "../words.js";

/** @typedef {{ label: string, value: string }} Fact `label` is English: the page words it as fact.<label>. */

export class Unreadable extends Error {
  /**
   * @param {string} why One English sentence: what an agent reads.
   * @param {{ format?: string, facts?: Fact[], code?: string, params?: Record<string, string | number> }} [more]
   *   `code` and `params` are the person's words: the catalog's why.<code>.
   */
  constructor(why, more = {}) {
    super(why);
    this.name = "Unreadable";
    this.why = why;
    this.format = more.format;
    this.facts = more.facts ?? [];
    this.code = more.code;
    this.params = more.params ?? {};
  }
}

export class PasswordNeeded extends Error {
  /** @param {boolean} wrong Whether a password was given and refused. */
  constructor(wrong) {
    super(wrong ? "That password is not right." : "This PDF is protected by a password.");
    this.name = "PasswordNeeded";
    this.wrong = wrong;
  }
}

/** The sentence a person reads for a book that cannot be shown. @param {{ why: string, code?: string, params?: Record<string, string | number> }} book */
export const whyOf = ({ why, code, params }) => (code ? t(`why.${code}`, params) : why);
