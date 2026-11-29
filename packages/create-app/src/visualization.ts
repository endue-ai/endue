import type { AppManifest } from "@endue-ai/bridge";
import { checkSection, devSection, heading } from "./readme";
import type { AppOptions } from "./template";
import { escapeHtml } from "./ui";
import controller from "./visualization/app.js?raw";
import html from "./visualization/index.html?raw";
import css from "./visualization/style.css?raw";
import test from "./visualization/test.js?raw";

export function renderVisualization(options: AppOptions): Record<string, string> {
  const { id, name, description = "A bar chart with editable data." } = options;
  const manifest: AppManifest = {
    id,
    name,
    description,
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [
      {
        id: "main",
        title: name,
        placement: "center",
        window: { size: { width: 760, height: 500 } },
      },
    ],
    contributes: {
      commands: [
        {
          id: `${id}.get-data`,
          title: `${name}: Read chart data`,
          description: "Read the chart's labels and values in display order.",
          agent: true,
          readOnly: true,
        },
        {
          id: `${id}.set-data`,
          title: `${name}: Update chart data`,
          description:
            "Replace the chart rows. Pass labels and nonnegative numeric values in display order.",
          agent: true,
          args: {
            type: "object",
            properties: {
              rows: {
                type: "array",
                maxItems: 100,
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", minLength: 1, maxLength: 120 },
                    value: { type: "number", minimum: 0 },
                  },
                  required: ["label", "value"],
                  additionalProperties: false,
                },
              },
            },
            required: ["rows"],
            additionalProperties: false,
          },
        },
      ],
    },
  };
  return {
    "app.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "README.md": [
      ...heading(options, description),
      ...devSection(
        "To add the app to your installed Desk, run `create-app install .` and reopen Desk.",
      ),
      "Edit `ui/index.html`, `ui/style.css`, and `ui/app.js` to make your visualization.",
      `Use \`${id}.set-data\` with an object containing a \`rows\` array and \`${id}.get-data\` to read it.`,
      "The starter needs no permissions. Connect other data sources through the app SDK.",
      "",
      ...checkSection("The test updates the chart through the same command that agents use."),
    ].join("\n"),
    "ui/index.html": html.replaceAll("{{name}}", () => escapeHtml(name)),
    "ui/main.js":
      'import { defineUiApp } from "@endue-ai/app-sdk";\nimport "@endue-ai/ui";\nimport { app } from "./app.js";\n\ndefineUiApp(app);\n',
    "ui/app.js": controller,
    "ui/style.css": css,
    "tests/app.test.js": test,
  };
}
