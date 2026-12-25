/** A setting that is on or off, as a row of Settings draws it. */
import { h } from "../shell/dom";

/** The kit's switch for `key`, on or off, named by `label`; it sets what it is turned to. */
export const toggle = (key: string, label: string, on: boolean, set: (on: boolean) => void) => {
  const box = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    checked: on,
    "aria-label": label,
    "data-key": key,
    onChange: () => set(box.checked),
  });
  return box;
};
