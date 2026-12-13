/**
 * The rest of an agent's sheet on the browser stub (ADR 0748; fixtures and the dev page, never
 * shipped), as the core's studio.outputs.list and studio.agents.wallpaper answer: a page of the
 * files an agent made, to the shell alone, and its wallpaper set to a built-in one or none. Miso
 * made four files, the newest 45 minutes before the epoch.
 */
import {
  StubError,
  type StubHandlers,
  type StudioOutput,
  type StudioWallpaper,
} from "@endue-ai/bridge";
import { EMPTY_ROWS, type StudioRecord } from "./studio-fixtures";

/** The files each agent made, the most recently changed first, by agent id. */
export type StudioOutputs = Record<string, StudioOutput[]>;

/** The files read at a time, as the core reads them. */
const PAGE = 30;

const iso = (epoch: number, minutesAgo: number) =>
  new Date(epoch - minutesAgo * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");

export function sampleOutputs(agentId: string, epoch: number): StudioOutputs {
  const file = (
    n: number,
    name: string,
    contentType: string,
    sizeBytes: number,
    minutesAgo: number,
  ): StudioOutput => ({
    id: `art_sample${n}`,
    name,
    path: `/${name}`,
    contentType,
    sizeBytes,
    createdAt: iso(epoch, minutesAgo + 5),
    updatedAt: iso(epoch, minutesAgo),
  });
  return {
    [agentId]: [
      file(1, "week-plan.md", "text/markdown", 1840, 45),
      file(2, "inbox-summary.pdf", "application/pdf", 182_000, 60 * 5),
      file(3, "calendar.png", "image/png", 96_500, 60 * 26),
      file(4, "contacts.csv", "text/csv", 4200, 60 * 24 * 3),
    ],
  };
}

export function sheetHandlers(
  find: (agentId: string) => StudioRecord,
  outputs: StudioOutputs,
  gate: (caller: string | undefined) => void,
): StubHandlers {
  return {
    "studio.outputs.list": ({ agentId, page }, caller) => {
      gate(caller);
      if (caller !== "desk") throw new StubError("permission_denied", "only the shell reads files");
      find(agentId);
      const at = ((page ?? 1) - 1) * PAGE;
      const mine = outputs[agentId] ?? [];
      return {
        outputs: structuredClone(mine.slice(at, at + PAGE)),
        more: at + PAGE < mine.length,
      };
    },
    "studio.agents.wallpaper": ({ agentId, wallpaper }, caller) => {
      gate(caller);
      const record = find(agentId);
      record.rows ??= structuredClone(EMPTY_ROWS);
      const chosen: StudioWallpaper | undefined = wallpaper
        ? { source: "builtin", id: wallpaper }
        : undefined;
      record.rows.theme = chosen ? { wallpaper: chosen } : {};
      return { theme: structuredClone(record.rows.theme) };
    },
  };
}
