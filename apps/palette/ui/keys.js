// A command's key hints. desk.keys.list names a key sequence chord by chord with one space between
// ("⌘K ⌘S", ADR 0118), so each binding is its chords, and the row shows one <kbd> per chord.

/** Each key's chords: ["⌘K ⌘S", "⇧⌘P"] → [["⌘K", "⌘S"], ["⇧⌘P"]]. */
export function chordsOf(keys) {
  return keys.map((key) => String(key).split(" ").filter(Boolean)).filter((c) => c.length > 0);
}

/** The hint as nodes: chords of a key in <kbd>s a space apart, keys a comma apart. */
export function keyHint(keys, make) {
  const nodes = [];
  for (const [i, chords] of chordsOf(keys).entries()) {
    if (i > 0) nodes.push(", ");
    for (const [j, chord] of chords.entries()) {
      if (j > 0) nodes.push(" ");
      nodes.push(make("kbd", { class: "desk-kbd" }, chord));
    }
  }
  return nodes;
}

/**
 * The keys the palette answers in `mode`, as [key, what it does] (SH-10): Enter runs a command,
 * chooses in a pick, and goes to the next question or runs while asking; Escape goes back a
 * question while asking and closes otherwise.
 * @param {{ kind: string, asking?: { at: number, questions: Array<{ pick?: unknown }> } } | null} mode
 * @param {import("./words.js").Say} t
 * @returns {Array<[string, string]>}
 */
export function modeKeys(mode, t) {
  if (mode?.kind === "args") {
    const asking = mode.asking;
    const last = !asking || asking.at + 1 >= asking.questions.length;
    const picks = Boolean(asking?.questions[asking.at]?.pick);
    return [
      ...(picks ? [/** @type {[string, string]} */ (["↑↓", t("hint.move")])] : []),
      ["↵", t(last ? "hint.run" : "hint.next")],
      ["Esc", t("hint.back")],
    ];
  }
  return [
    ["↑↓", t("hint.move")],
    ["↵", t(mode?.kind === "pick" ? "hint.choose" : "hint.run")],
    ["Esc", t("hint.close")],
  ];
}

/** Draw `modeKeys(mode)` into `footer`, each key a keycap; without `enter`, what Enter does is said beside. */
export function drawModeKeys(
  /** @type {HTMLElement} */ footer,
  /** @type {Parameters<typeof modeKeys>[0]} */ mode,
  /** @type {(tag: string, attributes?: Record<string, string>, text?: string) => HTMLElement} */ make,
  /** @type {import("./words.js").Say} */ t,
  enter = true,
) {
  const keys = modeKeys(mode, t).filter(([key]) => enter || key !== "↵");
  footer.replaceChildren(
    ...keys.map(([key, word]) => {
      const hint = make("span", { class: "hint" });
      hint.append(make("kbd", { class: "desk-kbd" }, key), ` ${word}`);
      return hint;
    }),
  );
}
