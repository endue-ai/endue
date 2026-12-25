// What the editor component itself says (its fold marks, its completion list, its list of problems,
// what it tells a screen reader), in the language in force when it says it.
import { t } from "../strings/index.js";
import { EditorState } from "../vendor/editor/editor-component.mjs";

export const phrases = EditorState.phrases.of({
  get Diagnostics() {
    return t("editor.phrases.problems");
  },
  get "No diagnostics"() {
    return t("editor.phrases.noProblems");
  },
  get close() {
    return t("editor.phrases.closeTheProblems");
  },
  get Completions() {
    return t("editor.phrases.completions");
  },
  get "Control character"() {
    return t("editor.phrases.controlCharacter");
  },
  get "Selection deleted"() {
    return t("editor.phrases.selectionDeleted");
  },
  get "current match"() {
    return t("editor.phrases.currentMatch");
  },
  get "folded code"() {
    return t("editor.phrases.foldedCode");
  },
  get "on line"() {
    return t("editor.phrases.onLine");
  },
  get "replaced $ matches"() {
    return t("editor.phrases.replacedMatches");
  },
  get "replaced match on line $"() {
    return t("editor.phrases.replacedMatchOnLine");
  },
  get unfold() {
    return t("editor.phrases.unfold");
  },
});
