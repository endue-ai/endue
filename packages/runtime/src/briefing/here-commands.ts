/**
 * `desk.place.here` (ADR 0903): Eris asks where the person is before she assumes a city. She answered
 * "today's weather" with "no place is set", then read a website for Seoul. The weather there has a file
 * of its own (`weather-commands.ts`).
 */
import type { Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { briefingText } from "./copy";
import type { Here } from "./here";

export const HERE = "desk.place.here";

export interface HereCommandDeps {
  here(): Promise<Here | undefined>;
  lang(): Language;
}

export function defineHereCommand(
  commands: Pick<Commands, "define">,
  deps: HereCommandDeps,
): () => void {
  return commands.define(HERE, {
    title: () => briefingText(deps.lang(), "command.here"),
    keywords: ["location", "place", "where", "위치", "장소", "여기", "현재 위치"],
    owner: "desk",
    run: async () => (await deps.here()) ?? { found: false },
    agent: {
      description:
        "Where the person is now: the place they set in Settings › Eris voice › Briefing, else the city this computer's network address is in, else the city its time zone names. Answers { name, lat, lon, source: set | network | time-zone, approximate }, or { found: false } when the person turned finding off or the network is not allowed. Use it before assuming a city for the weather, local time, opening hours or anything nearby; say it is approximate when it is.",
      args: { type: "object", properties: {}, additionalProperties: false },
      readOnly: true,
    },
  });
}
