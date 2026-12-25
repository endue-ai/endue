/** Select a model and one of the reasoning levels returned by the installed Codex. */
import type { CodexEffort, CodexModel } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { localText } from "./copy";

const EFFORT: Record<CodexEffort, Parameters<typeof localText>[1]> = {
  none: "effortNone",
  minimal: "effortMinimal",
  low: "effortLow",
  medium: "effortMedium",
  high: "effortHigh",
  xhigh: "effortXhigh",
  max: "effortMax",
  ultra: "effortUltra",
};

export function mountCodexOptions(ctx: ShellCtx, sessionModel: () => string | undefined) {
  const el = h("details", { class: "local-model-choices" });
  const label = h("summary", { class: "btn btn-xs local-model-label" });
  const panel = h("div", { class: "local-model-popover" });
  el.append(label, panel);
  let models: CodexModel[] | undefined;
  let loading = false;
  let failed = false;
  let model = "";
  let effort: CodexEffort | undefined;
  const cacheModel = () =>
    models?.find((row) => row.id === (model || sessionModel())) ??
    models?.find((row) => row.isDefault);
  async function load(): Promise<void> {
    const local = ctx.bridge.localAgents;
    if (!local?.models || loading || models) return;
    loading = true;
    failed = false;
    draw();
    try {
      models = await local.models();
      failed = models.length === 0;
    } catch {
      failed = true;
    } finally {
      loading = false;
      draw();
    }
  }
  el.addEventListener("toggle", () => {
    if (el.open && !failed) void load();
  });
  function draw(): void {
    const lang = ctx.store.get().lang;
    const tr = (key: Parameters<typeof localText>[1]) => localText(lang, key);
    const effortName = (value: CodexEffort) => tr(EFFORT[value]);
    const known = cacheModel();
    if (effort && !known?.efforts.includes(effort)) effort = undefined;
    const selectedEffort = effort ?? known?.defaultEffort;
    render(label, () => [
      h("span", {}, known?.label ?? (sessionModel() || tr("defaultModel"))),
      selectedEffort ? h("span", { class: "pop-muted" }, effortName(selectedEffort)) : null,
      icon("chevron-down", 12),
    ]);
    render(panel, () => {
      if (loading || (!models && !failed)) return [h("p", {}, tr("reading"))];
      if (failed)
        return [
          h("p", { role: "status" }, tr("modelUnavailable")),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-xs",
              onClick: () => {
                models = undefined;
                void load();
              },
            },
            tr("retry"),
          ),
        ];
      const select = h(
        "select",
        {
          class: "input desk-select",
          "aria-label": tr("model"),
          "data-key": "codex-model-select",
          onChange: (event: Event) => {
            model = (event.currentTarget as HTMLSelectElement).value;
            effort = undefined;
            draw();
          },
        },
        h("option", { value: "" }, tr("defaultModel")),
        models?.map((row) => h("option", { value: row.id }, row.label)),
      );
      select.value = model;
      const reason = h(
        "select",
        {
          class: "input desk-select",
          "aria-label": tr("effort"),
          "data-key": "codex-effort-select",
          disabled: !known?.efforts.length,
          onChange: (event: Event) => {
            const choice = (event.currentTarget as HTMLSelectElement).value;
            effort = known?.efforts.find((row) => row === choice);
            draw();
          },
        },
        h("option", { value: "" }, tr("defaultModel")),
        known?.efforts.map((value) => h("option", { value }, effortName(value))),
      );
      reason.value = effort ?? "";
      return [h("label", {}, tr("model"), select), h("label", {}, tr("effort"), reason)];
    });
  }
  draw();
  return {
    el,
    draw,
    acceptsImages: () => cacheModel()?.images !== false,
    values: () => ({ ...(model ? { model } : {}), ...(effort ? { effort } : {}) }),
  };
}
