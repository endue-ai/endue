// The workers' words: each is handed the language in force at its start and on each change, so what
// it words (a problem in the SQL, a file it cannot read) reads as the page does (index.js takes it).
import { onLanguage, spoken } from "./index.js";

/** @typedef {(url: URL, options?: { name?: string }) => Worker} StartWorker */

/** @param {StartWorker} startWorker The SDK's. @returns {StartWorker} */
export function speaking(startWorker) {
  /** @type {Set<WeakRef<Worker>>} */
  const started = new Set();
  onLanguage(() => {
    for (const ref of started) {
      const worker = ref.deref();
      if (worker) worker.postMessage({ words: spoken() });
      else started.delete(ref);
    }
  });
  return (url, options) => {
    const worker = startWorker(url, options);
    started.add(new WeakRef(worker));
    if (spoken().language !== "en") worker.postMessage({ words: spoken() });
    return worker;
  };
}
