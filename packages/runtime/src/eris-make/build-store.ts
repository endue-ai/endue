/**
 * The builds Eris handed to an agent (ADR 0952), kept in the runtime's store, so one that ended while
 * the desk was closed still shows its card at the next start.
 */
import type { BridgeClient, LocalAgentId } from "@endue-ai/bridge";

/** The runtime's store key that keeps the builds going on or waiting for the person. */
export const BUILDS_KEY = "eris.builds";

/** One build, as the store keeps it. */
export interface Building {
  app: string;
  name: string;
  summary: string;
  /** Eris's brief, as the person approved it. */
  request: string;
  agent: LocalAgentId;
  runId: string;
  folder: string;
  /** How many refused results went back to the agent within this yes. */
  tries: number;
  seeded: boolean;
  /** It builds a new version of one of her apps. */
  changed: boolean;
  /** The run whose end the person was told of. */
  told?: string;
}

export interface KeptBuilds {
  /** The builds; none while the store cannot be read, which is asked again the next time. */
  builds(): Promise<Building[]>;
  put(one: Building): Promise<void>;
  forget(app: string): Promise<void>;
  /** The build of the app `args` name, or an Error that there is none. */
  find(args: unknown): Promise<Building>;
}

export function keepBuilds(core: Pick<BridgeClient, "call">): KeptBuilds {
  let kept: Building[] | undefined;
  const read = async (): Promise<Building[]> => {
    if (kept) return kept;
    const { value } = await core.call("store.get", { key: BUILDS_KEY });
    kept ??= Array.isArray(value) ? (value as Building[]).filter((b) => b?.app) : [];
    return kept;
  };
  /**
   * One change of the kept builds at a time, each from the list as the last one left it. A list that
   * could not be read is not written over.
   */
  let writing: Promise<unknown> = Promise.resolve();
  const change = (next: (list: Building[]) => Building[]) => {
    const done = writing.then(async () => {
      kept = next(await read());
      await core.call("store.set", { key: BUILDS_KEY, value: kept });
    });
    writing = done.catch(() => {});
    return done;
  };
  return {
    builds: () => read().catch((): Building[] => []),
    put: (one) => change((list) => [...list.filter((b) => b.app !== one.app), one]),
    forget: (app) => change((list) => list.filter((b) => b.app !== app)),
    find: async (args) => {
      const app = (args as { app?: unknown } | undefined)?.app;
      const one = (await read()).find((b) => b.app === app);
      if (!one) throw new Error(`There is no build of ${String(app)}.`);
      return one;
    },
  };
}
