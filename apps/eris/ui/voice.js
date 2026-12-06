// Eris's voice in a plain page: a bright male system voice in the desk's language (ADR 0446). The
// soul text keeps its own timing (the script, or wordsFromText). On the desk her replies speak
// through the runtime's mouth and the Qwen voice instead.

/** System voices that are male, best first (macOS, Windows, Chrome). The Web Speech API has no gender. */
export const MALE = {
  en: [
    "Evan",
    "Nathan",
    "Tom",
    "Aaron",
    "Alex",
    "Daniel",
    "Oliver",
    "Microsoft Andrew",
    "Microsoft Guy",
    "Microsoft David",
    "Google UK English Male",
  ],
  ko: ["Minsu", "Jian", "Microsoft InJoon", "Reed", "Eddy", "Rocko"],
};

/** A male voice in `lang` ("en", "ko"), or null: then Eris only shows her words. */
export function pickVoice(voices, lang = "en") {
  const spoken = voices.filter((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === lang);
  for (const name of MALE[lang] ?? MALE.en) {
    const voice = spoken.find((candidate) => candidate.name.startsWith(name));
    if (voice) return voice;
  }
  return spoken.find((voice) => /\bmale\b/i.test(voice.name)) ?? null;
}

const SILENT = { speak() {}, cancel() {} };

/**
 * `speak(text)` says one sentence; `cancel()` stops whatever is being said. Automated browsers stay
 * silent (tests must not talk), and so does a system without a male voice in `lang`.
 */
export function createVoice(win, lang = "en") {
  const synth = win.speechSynthesis;
  if (!synth || !win.SpeechSynthesisUtterance || win.navigator.webdriver) return SILENT;
  synth.getVoices(); // the list fills in asynchronously; asking early starts loading it
  return {
    speak(text) {
      const voice = pickVoice(synth.getVoices(), lang);
      if (!voice || !text) return;
      const utterance = new win.SpeechSynthesisUtterance(
        text.replaceAll("E.R.I.S.", "E. R. I. S."),
      );
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 1;
      utterance.pitch = 1.05;
      synth.speak(utterance);
    },
    cancel() {
      synth.cancel();
    },
  };
}
