/**
 * Display rules (desk.display, like display-buffer-alist): which area a new surface goes to, how
 * big it is, and whether it takes the focus. Rules are asked in layer order, later layers first; the
 * first that matches decides. Without a matching rule, the manifest's placement stands.
 */
import type { AppInfo, SurfacePlacement } from "@endue-ai/bridge";
import { globMatch, type PolicySet } from "./policy";

/** What a rule is asked about. */
export interface DisplayRequest {
  app: string;
  surface: string;
  /** The placement the manifest asks for. */
  placement: SurfacePlacement | undefined;
}

export interface DisplayDecision {
  area: SurfacePlacement;
  /**
   * The span a rule asks for a center or floating surface, in the grid cells an older desk laid out;
   * no desk lays a grid out any more (ADR 0160): desk-wm opens the window in its slot.
   */
  columns: number;
  rows: number;
  /** The edge's width or height, for left, right and bottom surfaces. */
  pixels: number | undefined;
  reuse: boolean;
  focus: boolean;
  /** The app whose rule decided, or undefined when none matched. */
  rule: string | undefined;
}

export function decide(rules: PolicySet["display"], request: DisplayRequest): DisplayDecision {
  const rule = rules.find(({ match }) => {
    if (match.app !== undefined && !globMatch(match.app, request.app)) return false;
    if (match.surface !== undefined && match.surface !== request.surface) return false;
    if (match.placement !== undefined && match.placement !== request.placement) return false;
    return true;
  });
  return {
    area: rule?.area ?? request.placement ?? "center",
    columns: rule?.size?.columns ?? 1,
    rows: rule?.size?.rows ?? 1,
    pixels: rule?.size?.pixels,
    reuse: rule?.reuse ?? true,
    focus: rule?.focus ?? false,
    rule: rule?.owner,
  };
}

/** Placements of a surface that is a window: what a restored layout shows, or does not. */
const WINDOWS = new Set([undefined, "center", "floating"]);
/** What a window host leaves the runtime (`openSurface`): every other placement is a window. */
const NOT_WINDOWS = new Set(["overlay", "bottom"]);

export function windowPlacement(placement: string | undefined, windowHost = false): boolean {
  return windowHost ? !NOT_WINDOWS.has(placement ?? "center") : WINDOWS.has(placement);
}

/** Whether the app's first surface opens as a window under the current display rules. */
export function appWindowed(
  info: AppInfo,
  rules: PolicySet["display"],
  windowHost: boolean,
): boolean {
  const first = info.manifest?.surfaces?.[0];
  const { area } = decide(rules, {
    app: info.id,
    surface: first?.id ?? "main",
    placement: first?.placement,
  });
  return windowPlacement(area, windowHost);
}
