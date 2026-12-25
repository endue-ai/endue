import { t } from "./words.js";

const number = (label, value, min, max) => ({ label, value, min, max });
const choices = (label, options) => ({ label, options });

function fields(op, { width, height }) {
  switch (op) {
    case "crop":
      return {
        x: number(t("field.left"), 0, 0, width - 1),
        y: number(t("field.top"), 0, 0, height - 1),
        width: number(t("field.width"), width, 1, width),
        height: number(t("field.height"), height, 1, height),
      };
    case "resize":
      return {
        width: number(t("field.width"), width, 1, 16384),
        height: number(t("field.height"), height, 1, 16384),
      };
    case "rotate":
      return {
        degrees: choices(t("field.angle"), [
          [90, "90°"],
          [180, "180°"],
          [270, "270°"],
        ]),
      };
    case "flip":
      return {
        axis: choices(t("field.direction"), [
          ["horizontal", t("option.horizontal")],
          ["vertical", t("option.vertical")],
        ]),
      };
    case "adjust":
      return {
        brightness: number(t("field.brightness"), 0, -100, 100),
        contrast: number(t("field.contrast"), 0, -100, 100),
        saturation: number(t("field.saturation"), 0, -100, 100),
      };
    case "blur":
      return { radius: number(t("field.radius"), 2, 1, 32) };
    case "sharpen":
      return { amount: number(t("field.amount"), 50, 1, 100) };
    default:
      return {};
  }
}

export function createControls(operation, values) {
  const entries = new Map();
  let current = { width: 1, height: 1 };
  return {
    render(info) {
      current = info;
      entries.clear();
      values.replaceChildren();
      if (!info.document) return;
      for (const [key, config] of Object.entries(fields(operation.value, info))) {
        const label = document.createElement("label");
        label.className = "desk-form-field";
        const caption = document.createTextNode(config.label);
        label.append(caption);
        let input;
        if (config.options) {
          input = document.createElement("select");
          input.className = "desk-field";
          for (const [value, text] of config.options) input.add(new Option(text, value));
        } else {
          input = document.createElement("input");
          input.className = "desk-field";
          input.type = "number";
          input.required = true;
          input.min = config.min;
          input.max = config.max;
          input.value = config.value;
        }
        entries.set(key, {
          caption,
          options: config.options,
          input,
          numeric: !config.options || typeof config.options[0][0] === "number",
        });
        label.append(input);
        values.append(label);
      }
    },
    /** Say the labels (and the words of the choices) again, keeping what was entered. */
    relabel() {
      if (entries.size === 0) return;
      const shown = fields(operation.value, current);
      for (const [key, { caption, input, options }] of entries) {
        const config = shown[key];
        if (!config) continue;
        caption.data = config.label;
        if (options)
          config.options.forEach(([, text], index) => {
            if (input.options[index]) input.options[index].text = text;
          });
      }
    },
    read() {
      const edit = { op: operation.value };
      for (const [key, { input, numeric }] of entries) {
        edit[key] = numeric ? Number(input.value) : input.value;
      }
      return edit;
    },
  };
}
