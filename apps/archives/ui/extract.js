// Extraction to a destination folder chosen by the person or named in a command.
// Names that would land outside are
// refused and listed; where Archives may read the folder an existing file asks once for the run
// (overwrite, skip or stop), where it may not one is replaced and named (existing.js); a one-time
// grant lets one file through. The progress element counts files and bytes, and stop() (its Cancel, or
// Escape) ends the run between files and stops the entry being read.
import { formatSize, toBase64 } from "./bytes.js";
import { createExisting } from "./existing.js";
import { codeOf, scopeUnder } from "./files.js";
import { safeTarget } from "./safety.js";
import { Coded, Joined, Said, spoken, t, worded } from "./words.js";

/**
 * @typedef {import("./formats/archive.js").Archive} Archive
 * @typedef {import("./formats/archive.js").Entry} Entry
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {ReturnType<typeof import("./files.js").createFiles>} Files
 * @typedef {ReturnType<typeof import("./jobs.js").createJobs>} Jobs
 */

/** The most one entry may hold to be read whole into memory (an archive opened one level down). */
export const MEMORY_LIMIT = 512 * 1024 * 1024;
/**
 * The most one extracted file may hold: fs.write carries it whole, as base64, and in the desk's
 * webview a write of 64 MiB takes seconds while one of 128 MiB never reaches the core.
 */
export const EXTRACT_LIMIT = 64 * 1024 * 1024;

const STOP = Symbol("stop");
const aborted = (/** @type {unknown} */ error) =>
  /** @type {{ name?: string } | null} */ (error)?.name === "AbortError";
/** "3 files", for the English an agent reads. */
const plural = (/** @type {number} */ n, /** @type {string} */ word) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;
/** A sentence of the page that carries its English for an agent. */
const S = (
  /** @type {string} */ id,
  /** @type {Record<string, string | number>} */ params,
  /** @type {string} */ english,
) => new Said(id, params, english);

/** "x.tar.gz" -> "x": the folder name an archive extracts to. @param {string} name */
export function stem(name) {
  const m = /^(.+?)(\.tar)?\.[^.]+$/i.exec(name);
  return m?.[1] ?? `${name} contents`;
}

/**
 * @param {Pick<AppContext, "bridge" | "commands">} ctx
 * @param {Files} files
 * @param {{ say(text: string | { toString(): string }): void, changed(): void, jobs: Jobs }} out
 */
export function createExtractor({ bridge, commands }, files, out) {
  let stopping = false;
  let running = false;
  let choosing = false;

  /** One answer from the palette; undefined when cancelled. @param {object} args */
  const pick = (args) =>
    commands.run("desk.palette.pick", args).then(
      (answer) => (typeof answer === "string" && answer.trim() ? answer.trim() : undefined),
      () => undefined,
    );

  /**
   * @param {Archive} archive
   * @param {Entry[]} chosen files and links, in the archive's order
   * @param {{ name: string, beside: string, to?: string }} what the archive and its destination
   */
  const runExtract = async (archive, chosen, what) => {
    if (archive.refusal) return out.say(worded(archive.refusal) ?? archive.refusal);
    if (chosen.length === 0) return out.say(new Said("say.nothing"));
    const destination = async () => {
      if (what.to !== undefined) return { answer: what.to, chosen: false };
      const dialog = await bridge
        .call("dialog.open", {
          kind: "folders",
          intent: "destination",
          startIn: what.beside,
          title: t("extract.dialog", { name: what.name.slice(0, 150) }),
        })
        .catch((error) => {
          if (codeOf(error) !== "unsupported") throw error;
          return undefined;
        });
      if (dialog) return { answer: dialog.cancelled ? undefined : dialog.paths[0], chosen: true };
      const fallback = `${what.beside}/${stem(what.name)}`;
      const answer = await pick({
        title: t("extract.pick", { name: what.name }),
        items: [{ id: fallback, label: fallback, detail: t("extract.newFolder") }],
        free: true,
        placeholder: fallback,
      });
      return { answer, chosen: false };
    };
    const granted = async () => {
      const { answer, chosen } = await destination();
      if (!answer) return undefined;
      const target = answer.replace(/\/+$/, "");
      if (
        !target ||
        /[*?]/u.test(target) ||
        target.includes("\0") ||
        target.split("/").includes("..")
      )
        throw new Coded("Give an exact destination folder.", "error.destination");
      const write = scopeUnder("fs:write", target);
      const held =
        chosen ||
        (await bridge.call("perm.query", { permission: write }).then(
          ({ grants }) => grants.some((grant) => grant.duration !== "once"),
          () => false,
        ));
      const allowed = held
        ? { granted: true, once: false, grantId: undefined }
        : await files.request(write, t("permission.extract", { name: what.name, target }));
      return { target, write, allowed };
    };
    const grant = await granted();
    if (!grant) return out.say(new Said("say.noneExtracted"));
    const { target, write, allowed } = grant;
    if (!allowed.granted) {
      const why = { code: "permission_denied", message: `Not allowed to write ${target}.` };
      return out.say(new Coded("Nothing was extracted.", "say.noneExtracted", {}, why));
    }

    /** @type {Array<{ entry: Entry, path: string }>} */
    const plan = [];
    /** @type {string[]} */
    const refused = [];
    /** @type {string[]} */
    const locked = [];
    /** @type {string[]} */
    const links = [];
    /** @type {string[]} */
    const unread = [];
    /** @type {string[]} */
    const large = [];
    for (const entry of chosen) {
      const safe = safeTarget(
        target,
        entry.path,
        entry.kind === "link" ? (entry.link ?? "") : undefined,
      );
      if ("refused" in safe) refused.push(entry.path);
      else if (entry.encrypted) locked.push(entry.path);
      else if (entry.kind === "link") links.push(entry.path);
      else if (entry.refusal) unread.push(entry.path);
      else if (entry.size > EXTRACT_LIMIT) large.push(entry.path);
      else plan.push({ entry, path: safe.path });
    }
    // A once grant is spent by the first call it allows: it writes one file, and is given back when
    // it would write none or could not write them all.
    if (allowed.once && plan.length !== 1) await files.giveBack(allowed.grantId);
    if (allowed.once && plan.length > 1) {
      return out.say(new Said("say.once", { name: what.name, count: plan.length }));
    }
    const total = plan.reduce((n, p) => n + Math.max(0, p.entry.size), 0);
    let done = 0;
    let bytes = 0;
    let skipped = 0;
    /** Files a write replaced where Archives could not see them first. @type {string[]} */
    const replaced = [];
    /** @type {"overwrite" | "skip" | undefined} */
    let existing;
    const there = createExisting(bridge, target);
    const counts = () =>
      t("progress.counts", {
        done,
        count: plan.length,
        bytes: formatSize(bytes),
        total: formatSize(total),
      });
    /** @type {import("./jobs.js").Running["report"]} */
    let report = () => {};
    const tell = () =>
      total > 0 ? report(bytes, total, counts()) : report(done, plan.length, counts());

    /** @param {{ entry: Entry, path: string }} item @param {Uint8Array} data */
    const put = async (item, data) => {
      if (stopping) throw STOP;
      const said = item.entry.size < 0 ? EXTRACT_LIMIT : item.entry.size;
      if (data.length > Math.min(said, EXTRACT_LIMIT))
        throw new Coded(
          `${item.entry.path} holds more than the archive says: it is damaged.`,
          "error.larger",
          { path: item.entry.path },
        );
      if (await there.has(item.path)) {
        if (!existing) {
          const choice = await pick({
            title: t("extract.exists", { path: item.path.slice(target.length + 1), target }),
            items: [
              { id: "overwrite", label: t("extract.overwrite"), detail: t("extract.overwriteWhy") },
              { id: "skip", label: t("extract.skip"), detail: t("extract.skipWhy") },
              { id: "stop", label: t("extract.stop"), detail: t("extract.stopWhy") },
            ],
          });
          if (choice !== "overwrite" && choice !== "skip") throw STOP;
          existing = choice;
        }
        if (existing === "skip") {
          skipped++;
          return;
        }
      }
      try {
        const { version } = await bridge.call("fs.write", {
          path: item.path,
          content: toBase64(data),
          encoding: "base64",
          createDirs: true,
          scope: write,
        });
        if (version && there.blind) replaced.push(item.path.slice(target.length + 1));
      } catch (error) {
        const { path } = item;
        throw new Coded(`Could not write ${path}.`, "error.writeFailed", { path }, error);
      }
      done++;
      bytes += data.length;
      tell();
      if (stopping) throw STOP;
    };

    running = true;
    stopping = false;
    out.changed();
    if (plan.length) out.say(new Said("say.extracting", { count: plan.length, target }));
    /** The sentences said one after another: each with the English an agent reads. @type {Said[]} */
    let ending;
    /** What ended it before its last file. @type {Coded | undefined} */
    let failure;
    try {
      await out.jobs.run(
        t("progress.extracting", { name: what.name }),
        counts(),
        async (job) => {
          report = job.report;
          tell();
          const read = { signal: job.signal };
          const byEntry = new Map(plan.map((p) => [p.entry, p]));
          if (archive.each)
            await archive.each(
              plan.map((p) => p.entry),
              (entry, data) => put(/** @type {any} */ (byEntry.get(entry)), data),
              read,
            );
          else
            for (const item of plan) {
              if (stopping) throw STOP;
              // Never more than the archive says it holds: an entry that inflates past its size
              // stops there and fails as damaged, however much it would make.
              const said = item.entry.size < 0 ? EXTRACT_LIMIT : item.entry.size;
              const most = Math.min(said, EXTRACT_LIMIT) + 1;
              await put(item, await archive.read(item.entry, most, read));
            }
        },
        { cancel: () => stop() },
      );
      const size = formatSize(bytes);
      ending = [
        done === 0
          ? S("say.noneExtracted", {}, "Nothing was extracted.")
          : S(
              "say.extracted",
              { count: done, size, target },
              `Extracted ${plural(done, "file")} (${size}) to ${target}.`,
            ),
      ];
    } catch (error) {
      const stopped = S(
        "say.stopped",
        { done, count: plan.length },
        `Stopped after ${done} of ${plural(plan.length, "file")}.`,
      );
      ending = [stopped];
      if (error !== STOP && !(stopping && aborted(error))) failure = spoken(error);
    } finally {
      running = false;
      stopping = false;
      out.changed();
    }
    if (skipped)
      ending.push(S("say.skipped", { count: skipped }, `Skipped ${skipped} that already existed.`));
    if (replaced.length) {
      const one = replaced.length === 1;
      const named = replaced.slice(0, 10).join(", ");
      const more = replaced.length > 10 ? ` and ${replaced.length - 10} more` : "";
      ending.push(
        S(
          replaced.length > 10 ? "say.replacedMore" : "say.replaced",
          { count: replaced.length, named, more: replaced.length - 10 },
          `Replaced ${plural(replaced.length, "file")} that ${one ? "was" : "were"} already there: ${named}${more}; the desk keeps what ${one ? "it" : "they"} held in ${one ? "its" : "their"} history.`,
        ),
      );
    }
    const listed = (
      /** @type {string} */ id,
      /** @type {string} */ english,
      /** @type {string[]} */ paths,
      extra = {},
    ) =>
      paths.length &&
      ending.push(
        S(
          id,
          { count: paths.length, list: paths.join(", "), ...extra },
          `${english}${paths.join(", ")}.`,
        ),
      );
    listed("say.refused", `Refused ${refused.length} outside the folder: `, refused);
    listed("say.locked", "Encrypted, not extracted: ", locked);
    listed("say.links", "Links are not created: ", links);
    listed("say.unread", "Not readable here: ", unread);
    listed(
      "say.large",
      `Larger than ${formatSize(EXTRACT_LIMIT)}, which the desk cannot write in one piece yet: `,
      large,
      { size: formatSize(EXTRACT_LIMIT) },
    );
    const partial = [refused, locked, links, unread, large].some((paths) => paths.length > 0);
    const said = new Joined(ending, { failure, partial });
    out.say(said);
    return { to: target, written: done, skipped, status: said.english };
  };

  const stop = () => {
    if (running) stopping = true;
  };

  /** @type {typeof runExtract} */
  const extract = async (archive, chosen, what) => {
    if (choosing) return out.say(new Said("say.running"));
    choosing = true;
    try {
      return await runExtract(archive, chosen, what);
    } finally {
      choosing = false;
    }
  };

  return {
    extract,
    stop,
    get running() {
      return running;
    },
  };
}
