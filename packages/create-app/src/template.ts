// Rendering a new app folder: the options every kind takes, and the kind's template.

import { KINDS, type TemplateKind } from "./kinds";
import { renderVisualization } from "./visualization";

export type { TemplateKind } from "./kinds";

export interface AppOptions {
  /** Manifest id, already checked with `checkId`. */
  id: string;
  /** Display name, shown as the surface title and the page heading. */
  name: string;
  /** One sentence about what the app does; left out of the manifest when absent. */
  description?: string;
  /** `ui` when absent. */
  kind?: TemplateKind;
  preset?: "visualization";
  /** @deprecated Theme tests resolve their dependencies through the SDK test host. */
  desk?: string;
}

/** Every file of the app folder, keyed by its path relative to the folder. */
export function renderApp(options: AppOptions): Record<string, string> {
  if (options.preset === "visualization") return renderVisualization(options);
  return KINDS[options.kind ?? "ui"].render(options);
}
