/** The strip's icons, from the desk's set (`@endue-ai/ui`): tile, cascade, spread and back. */
import { icon } from "../shell/icons";

export type ArrangeIcon = "tile" | "cascade" | "spread" | "restore";

export function arrangeIcon(name: ArrangeIcon, size = 18): SVGSVGElement {
  return icon(`arrange-${name}`, size);
}
