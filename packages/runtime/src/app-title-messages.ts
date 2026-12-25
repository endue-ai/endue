import { type AppInfo, type Language, type MessageCatalog, messageText } from "@endue-ai/bridge";
import type { AppCommands } from "./app-commands";
import type { AppHostDeps, AppHostOptions } from "./app-host-deps";
import type { ChangeHost } from "./apps-events";

function hasTitleMessages({ manifest }: AppInfo): boolean {
  return (
    !!manifest?.messages &&
    (manifest.surfaces?.some((surface) => surface.titleMessage) === true ||
      manifest.contributes?.commands?.some((command) => command.titleMessage) === true)
  );
}

/** The title of an app's window. */
export const windowTitle = ({ id, manifest }: AppInfo): string =>
  manifest?.surfaces?.[0]?.title ?? manifest?.name ?? id;

/** Open windows and registered commands take their titles in the desk's language now. */
export function retitle(
  host: Pick<ChangeHost, "mounted" | "list" | "windows">,
  commands: Pick<AppCommands, "retitle">,
  deps: Pick<AppHostDeps, "listed" | "retitle">,
): void {
  const apply = (all: AppInfo[]) => {
    deps.listed?.(all);
    commands.retitle(all);
    for (const info of all) {
      const was = host.mounted.get(info.id);
      if (!was) continue;
      host.mounted.set(info.id, { ...was, manifest: info.manifest });
      for (const key of host.windows(info.id))
        deps.retitle?.(key, windowTitle(info), windowTitle(was));
    }
  };
  void host
    .list(Number.POSITIVE_INFINITY)
    .then(apply)
    .catch(() => {});
}

/** How long a list waits for catalogs, so that a start shows and registers its titles once. */
const MOMENT_MS = 50;

type Titles = Readonly<Record<string, string>>;

/** One catalog's titles for one revision of an app: `titles` is there once the file is read. */
interface Reading {
  revision: number;
  titles?: Titles;
  done: Promise<void>;
}

async function readTitles(url: string, language: Language, ids: string[]): Promise<Titles> {
  const response = await fetch(url);
  const catalog: unknown = response.ok ? await response.json() : undefined;
  if (!catalog || typeof catalog !== "object") return {};
  const known = { [language]: catalog as MessageCatalog };
  return Object.fromEntries(
    ids
      .filter((id) => Object.hasOwn(catalog, id))
      .map((id) => [id, messageText(known, language, id)]),
  );
}

const idsOf = ({ manifest }: AppInfo): string[] =>
  [...(manifest?.surfaces ?? []), ...(manifest?.contributes?.commands ?? [])].flatMap(
    ({ titleMessage }) => titleMessage ?? [],
  );

function titled({ manifest, ...info }: AppInfo, titles: Titles | undefined): AppInfo {
  const named = <T extends { title?: string; titleMessage?: string }>(it: T): T => {
    const title = it.titleMessage && titles?.[it.titleMessage];
    return title ? { ...it, title } : it;
  };
  const { surfaces, contributes } = manifest ?? {};
  return {
    ...info,
    manifest: manifest && {
      ...manifest,
      ...(surfaces && { surfaces: surfaces.map(named) }),
      ...(contributes?.commands && {
        contributes: { ...contributes, commands: contributes.commands.map(named) },
      }),
    },
  };
}

/**
 * App lists with their titles in the desk's language (ADR 0393, ADR 0458): the manifest's are the
 * English ones, and any other language's come from its catalog, read once per revision of an app. A
 * list waits `wait` ms for catalogs not read yet and goes without; `late` hears when they are in.
 */
export function readTitleMessages(
  url: AppHostOptions["url"],
  language: () => Language,
  late: () => void = () => {},
) {
  /** By app and language. */
  const readings = new Map<string, Reading>();
  const reading = (info: AppInfo, current: Language): Reading => {
    const key = `${info.id} ${current}`;
    const known = readings.get(key);
    if (known?.revision === info.revision) return known;
    const { messages, surfaces } = info.manifest ?? {};
    const surface = surfaces?.[0]?.id ?? "main";
    const file = url(info.id, `${messages}/${current}.json`, info.revision, surface);
    const fresh: Reading = { revision: info.revision, done: Promise.resolve() };
    fresh.done = readTitles(file, current, idsOf(info))
      .catch(() => ({}))
      .then((titles) => {
        fresh.titles = titles;
      });
    readings.set(key, fresh);
    return fresh;
  };

  let waiting: Promise<unknown> | undefined;
  /** Tell `late` once, however many lists wait for catalogs. */
  const tell = (reads: Promise<unknown>) => {
    const last = Promise.all([waiting, reads]).then(() => {
      if (waiting === last) late();
    });
    waiting = last;
  };

  const inLanguage = (info: AppInfo, current: Language): AppInfo =>
    hasTitleMessages(info) ? titled(info, reading(info, current).titles) : info;

  function list(apps: AppInfo[], wait = MOMENT_MS): AppInfo[] | Promise<AppInfo[]> {
    const current = language();
    if (current === "en") return apps;
    const unread = apps
      .filter(hasTitleMessages)
      .map((info) => reading(info, current))
      .filter(({ titles }) => !titles);
    if (unread.length === 0) return apps.map((info) => inLanguage(info, current));
    const reads = Promise.all(unread.map(({ done }) => done));
    return within(reads, wait).then((read) => {
      if (language() !== current) return list(apps, wait);
      if (!read) tell(reads);
      return apps.map((info) => inLanguage(info, current));
    });
  }

  /**
   * An app as a window of it opens: `late` renames only what is open, so one listed without its
   * catalog takes the titles read since.
   */
  function now(info: AppInfo): AppInfo {
    const current = language();
    return current === "en" ? info : inLanguage(info, current);
  }
  return { list, now };
}

/** Whether `work` is done within `ms`. */
function within(work: Promise<unknown>, ms: number): Promise<boolean> {
  const done = work.then(() => true);
  if (ms === Number.POSITIVE_INFINITY) return done;
  return Promise.race([done, new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
}
