/**
 * The hand-written sheets the desk serves as one `/_desk/base.css`, in order: the base (reset, focus
 * and the design system's kit classes), the page patterns (layouts and feedback, ADR 0265), the parts
 * of a page a person works in (where they can go, its numbers, rows and code, and its errors, ADR
 * 0943), the states of a control and the parts of a form (ADR 0955), what stands over a page or across
 * it (ADR 0956), where a thing stands and who did what (ADR 0957), who uses a page together (ADR 0964), the
 * parts of an answer (its surface, its figures and its controls, ADR 0895), the roles (the briefing
 * title and a document's paper), an app's mark, wherever the desk or a page names an app (ADR 0944),
 * and what they all show in forced colours, last so that it wins over them. Each source stays one concern; a page links one sheet. The
 * build (vite.config.ts) and the runtime e2e's fixture server join them the same way.
 */
export const BASE_SHEETS = [
  "base.css",
  "components.css",
  "patterns.css",
  "nav.css",
  "data.css",
  "errors.css",
  "controls.css",
  "form.css",
  "overlays.css",
  "browse.css",
  "record.css",
  "together.css",
  "answer.css",
  "answer-figures.css",
  "answer-controls.css",
  "roles.css",
  "marks.css",
  "forced-colors.css",
] as const;

/** The served `base.css`: every sheet of `BASE_SHEETS`, read by `read`, one after another. */
export function joinSheets(read: (name: (typeof BASE_SHEETS)[number]) => string): string {
  return `${BASE_SHEETS.map((name) => read(name).trimEnd()).join("\n\n")}\n`;
}
