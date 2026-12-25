// The icons the first run's desk frame and source cards draw: the desk's own set (`<desk-icon>` of
// @endue-ai/ui), so the frame Eris switches on looks like the desk it becomes.
import "@endue-ai/ui";

/** An icon by name at one of the set's sizes (12, 14, 16, 20), hidden from assistive technology. */
export function icon(name, size = 20) {
  const node = document.createElement("desk-icon");
  node.setAttribute("name", name);
  node.setAttribute("size", String(size));
  node.setAttribute("class", `icon icon-${name}`);
  return node;
}
