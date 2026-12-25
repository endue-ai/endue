/**
 * Files dropped on a part of a page (ADR 0955). `fileDrop` marks the part while files hang over it, as
 * the app SDK marks where a drag from another window would land (`data-desk-drop`, controls.css), and
 * hands them over; anything else dragged, such as a word or a card, passes.
 */

const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/** Takes the files dropped on `target` until the function it returns is called. */
export function fileDrop(target: HTMLElement, take: (files: File[]) => void): () => void {
  // Crossing from the part to one inside it leaves the first and enters the second: count them.
  let inside = 0;
  const over = (on: boolean) => {
    if (!on) inside = 0;
    if (on) target.setAttribute("data-desk-drop", "copy");
    else target.removeAttribute("data-desk-drop");
  };
  const enter = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    inside += 1;
    over(true);
  };
  const move = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    // Without this the browser opens the file in place of the page.
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const leave = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    inside -= 1;
    if (inside <= 0) over(false);
  };
  const drop = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    over(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) take(files);
  };
  const heard = { dragenter: enter, dragover: move, dragleave: leave, drop } as const;
  const names = Object.keys(heard) as (keyof typeof heard)[];
  for (const name of names) target.addEventListener(name, heard[name]);
  return () => {
    over(false);
    for (const name of names) target.removeEventListener(name, heard[name]);
  };
}
