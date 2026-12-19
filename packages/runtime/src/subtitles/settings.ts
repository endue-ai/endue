/**
 * Live subtitles' desk settings (ADR 0832): the language the others speak (the recogniser cannot
 * tell it), whether the original words are kept on this Mac, whether the person's own words are
 * subtitled too, and the person's yes to Eris hearing another app's sound. Only the person changes
 * them; the runtime reads them as each subtitles session starts.
 */
import { LANGUAGES, type Language, type SettingContribution } from "@endue-ai/bridge";

export const FROM = "desk.eris.subtitles.from";
export const KEEP = "desk.eris.subtitles.keep";
export const MINE = "desk.eris.subtitles.mine";
export const ALLOWED = "desk.eris.subtitles.allowed";

/** The language the others speak, as the setting says it; English when unset or unknown. */
export function fromOf(value: unknown): Language {
  return LANGUAGES.includes(value as Language) ? (value as Language) : "en";
}

export const SUBTITLES_SETTINGS: Record<string, SettingContribution> = {
  [FROM]: {
    kind: "string",
    default: "en",
    choices: [...LANGUAGES],
    description:
      "The language the people in a call or a video speak, for live subtitles (ADR 0832): ko, en, ja, zh, fr or de. The subtitles show in the desk's language; when both are the same, the words show as they are heard.",
  },
  [KEEP]: {
    kind: "boolean",
    default: false,
    description:
      "Keep the words heard in a call or video with subtitles, as heard and translated (ADR 0832). Off, they are forgotten once her summary is made; on, the last 20 are kept on this Mac only.",
  },
  [MINE]: {
    kind: "boolean",
    default: false,
    description:
      "Subtitle your own words too (ADR 0832): the microphone is heard as well while subtitles run. Off, your microphone stays yours.",
  },
  [ALLOWED]: {
    kind: "boolean",
    default: false,
    description:
      "You said yes to Eris hearing the sound of the app you turn subtitles on for (ADR 0832). Off, she asks first. macOS asks for System Audio Recording once too. Only you change it: Eris cannot.",
  },
};
