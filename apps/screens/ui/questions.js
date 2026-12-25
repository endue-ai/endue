// The two questions a connection may ask: the sign-in (a user name and a password, never kept) and a
// key to trust. Each is the kit's dialog, and whatever is not an answer is a no.
import { openDialog } from "@endue-ai/ui";

/**
 * @typedef {import("./session.js").CredentialAsk} CredentialAsk
 * @typedef {import("./session.js").Credentials} Credentials
 */

/**
 * @param {Document} doc
 * @param {import("./words.js").Say} t
 */
export function createQuestions(doc, t) {
  /** Takes back the question that is open. */
  let open = new AbortController();

  /**
   * @template T
   * @param {{ title: string, body: Node[], action: string, focus?: () => HTMLElement, answer: () => T, no: T }} question
   * @returns {Promise<T>}
   */
  const ask = ({ title, body, action, focus, answer, no }) =>
    new Promise((resolve) => {
      let said = no;
      const button = (/** @type {string} */ words) => {
        const el = doc.createElement("button");
        el.type = "button";
        el.className = "desk-btn";
        el.textContent = words;
        return el;
      };
      const cancel = button(t("cancel"));
      const go = button(action);
      go.classList.add("desk-btn-primary");
      const dialog = openDialog({
        title,
        body,
        actions: [cancel, go],
        focus: focus ?? (() => cancel),
        closed: () => resolve(said),
        signal: open.signal,
      });
      cancel.addEventListener("click", () => dialog.close());
      go.addEventListener("click", () => {
        said = answer();
        dialog.close();
      });
    });

  /** A field under its name. @param {string} words @param {Partial<HTMLInputElement>} props */
  const field = (words, props) => {
    const label = doc.createElement("label");
    label.className = "desk-form-field";
    const name = doc.createElement("span");
    name.textContent = words;
    const input = doc.createElement("input");
    input.className = "desk-field";
    Object.assign(input, props);
    label.append(name, input);
    return { label, input };
  };

  return {
    /** The session is over: nothing is asked any more. */
    stop() {
      open.abort();
      open = new AbortController();
    },

    /**
     * The sign-in the other Mac asks for; null when the person cancels. The password field is
     * emptied as soon as it is read.
     * @param {CredentialAsk} request
     * @returns {Promise<Credentials | null>}
     */
    credentials(request) {
      const user = request.types.includes("username")
        ? field(t("add.username"), {
            name: "username",
            autocomplete: "username",
            value: request.username ?? "",
          })
        : null;
      const password = field(t("signin.password"), {
        name: "password",
        type: "password",
        autocomplete: "current-password",
      });
      return ask({
        title: t("signin.title"),
        body: [...(user ? [user.label] : []), password.label],
        action: t("signin.submit"),
        focus: () => (user && !user.input.value ? user : password).input,
        answer: () => ({
          ...(user ? { username: user.input.value } : {}),
          password: password.input.value,
        }),
        no: /** @type {Credentials | null} */ (null),
      }).finally(() => {
        password.input.value = "";
      });
    },

    /**
     * Whether to trust the key the other computer showed, by its fingerprint.
     * @param {string} fingerprint
     */
    trust(fingerprint) {
      const what = doc.createElement("p");
      what.textContent = t("trust.body");
      const key = doc.createElement("code");
      key.className = "fingerprint";
      key.textContent = fingerprint;
      return ask({
        title: t("trust.title"),
        body: [what, key],
        action: t("trust.submit"),
        answer: () => true,
        no: false,
      });
    },
  };
}
