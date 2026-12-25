// The pictures of a note's preview: files beside the note, in the home folder or elsewhere on the disk,
// which the page loads through fs.url under notes' own grants. Nothing comes from the web. A file notes
// may not read yet is left as its words, and asked for only when the person presses for it.
import { aloneOf, codeOf } from "./grants.js";
import { folderOf, isPicture, nameOf } from "./paths.js";

/**
 * @typedef {{ url?: string, refused?: string }} Found a picture's URL, or the file notes may not read
 */

/** A bigger file stays its words, in bytes. */
const LARGEST = 8 * 1024 * 1024;
/** Pictures of one note, at most: the desk keeps an app's newest 1024 file URLs. */
export const MOST = 500;
/** Files asked for at once: the person reads their names in the question. */
export const AT_ONCE = 20;

const decoded = (/** @type {string} */ address) => {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
};

/** Where `address` leads from `folder`, or undefined past its root or off the disk. */
function pathOf(/** @type {string} */ address, /** @type {string} */ folder) {
  const file = address
    .replace(/^file:\/\/(?:localhost)?(?=\/)/iu, "")
    .replace(/^\/(?=[a-z]:\/)/iu, "");
  const drive = /^[a-z]:\//iu.test(file);
  // Another scheme, or another host's.
  if ((!drive && /^[a-z][a-z\d+.-]*:/iu.test(file)) || file.startsWith("//")) return undefined;
  const absolute = drive || /^(?:\/|~\/)/u.test(file);
  const [root = "", ...steps] = (absolute ? file : `${folder}/${file}`).split("/");
  /** @type {string[]} */
  const parts = [];
  for (const step of steps) {
    if (step === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (step !== "" && step !== ".") parts.push(step);
  }
  return [root, ...parts].join("/");
}

/**
 * The files `address` may name in the note at `note`, the likeliest first: read as a URL is (`%20` is a
 * space, `?` and `#` end the name), then as it is written; a name's letters whole or in their parts.
 * @param {string} address @param {string} note
 */
export function filesOf(address, note) {
  const bare = address.replace(/[?#].*$/su, "");
  /** @type {Set<string>} */
  const files = new Set();
  // A Mac's Finder writes a Korean name in its parts, and the keyboard types it whole.
  for (const written of [decoded(bare), bare, address])
    for (const name of [written, written.normalize("NFC"), written.normalize("NFD")]) {
      const path = pathOf(name, folderOf(note));
      if (path && isPicture(path) && !/[\\\p{Cc}]/u.test(path)) files.add(path);
    }
  return [...files];
}

/**
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["bridge"], "call">} bridge
 * @param {import("@endue-ai/app-sdk").AppMessages["t"]} t
 */
export function createPictures(bridge, t) {
  let note = "";
  /** What is known of each address in the note. @type {Map<string, Found | Promise<Found>>} */
  let known = new Map();
  /** The files the preview drawn last may not read. @type {Set<string>} */
  let refused = new Set();
  let changed = () => {};

  /** @returns {Promise<Found>} */
  const look = async (/** @type {string} */ address) => {
    for (const path of filesOf(address, note)) {
      try {
        const scope = aloneOf("fs:read", path);
        const { url, size } = await bridge.call("fs.url", { path, scope });
        return size > LARGEST ? {} : { url };
      } catch (error) {
        // A name that reads as a pattern would ask for more than the file.
        if (codeOf(error) === "permission_denied")
          return /[*?]/u.test(path) ? {} : { refused: path };
      }
    }
    return {};
  };

  return {
    /** A drawing of the note at `path` begins. `again` looks for its pictures anew. */
    begin(/** @type {string} */ path, /** @type {boolean} */ again) {
      if (again || path !== note) known = new Map();
      note = path;
      refused = new Set();
    },

    /** The URL of the picture at `address`, or nothing, now or later. */
    find(/** @type {string} */ address) {
      const drawing = refused;
      const answer = (/** @type {Found} */ found) => {
        if (found.refused) {
          drawing.add(found.refused);
          changed();
        }
        return found.url;
      };
      const held = known;
      const found = held.get(address);
      if (found instanceof Promise) return found.then(answer);
      if (found || held.size >= MOST) return answer(found ?? {});
      const looking = look(address);
      held.set(address, looking);
      return looking.then((what) => {
        held.set(address, what);
        return answer(what);
      });
    },

    /** How many files the preview may not read. */
    refused: () => refused.size,

    /** Hear when that changes. */
    onChange(/** @type {() => void} */ listener) {
      changed = listener;
    },

    /** Ask for those files, as the person pressed for. Answers whether they may be read now. */
    async allow() {
      const paths = [...refused].slice(0, AT_ONCE);
      const reason = t("perm.pictures", { name: nameOf(note) });
      const { granted } = await bridge
        .call("perm.request", { permission: { permission: "fs:read", paths }, reason, again: true })
        .catch(() => ({ granted: false }));
      return granted;
    },
  };
}
