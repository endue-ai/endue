/**
 * The rest of an agent's sheet in the window's Studio inspector (ADR 0748), without a DOM: the
 * files the agent made, read when Outputs opens and a page more on asking; its wallpaper set to a
 * built-in one or none, after which the agent's facets are read again (keepAgent), so the board
 * names the new one.
 */
import type { StudioBuiltinWallpaper, StudioOutput } from "@endue-ai/bridge";
import type { StudioSheetBridge } from "../../../bridge/types";

export interface SheetState {
  /** What is on its way: `wallpaper`, `outputs`; empty when nothing is. */
  busy: string;
  failure: string;
  outputs: {
    state: "idle" | "reading" | "read" | "failed";
    items: StudioOutput[];
    /** The last page read; more follow it when `more`. */
    page: number;
    more: boolean;
    failure: string;
  };
}

export interface SheetControl {
  state(): SheetState;
  /** Read the first page of files again. */
  readOutputs(): Promise<void>;
  /** Read the page after the last one. */
  moreOutputs(): Promise<void>;
  wallpaper(choice: StudioBuiltinWallpaper | null): Promise<void>;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function sheetControl(
  sheet: StudioSheetBridge,
  agentId: string,
  host: { kept(): Promise<void>; changed(): void },
): SheetControl {
  let s: SheetState = {
    busy: "",
    failure: "",
    outputs: { state: "idle", items: [], page: 0, more: false, failure: "" },
  };
  const set = (next: Partial<SheetState>) => {
    s = { ...s, ...next };
    host.changed();
  };

  async function page(n: number) {
    if (s.busy) return;
    set({ busy: "outputs", outputs: { ...s.outputs, state: "reading", failure: "" } });
    try {
      const read = await sheet.outputs(agentId, n);
      const items = n === 1 ? read.outputs : [...s.outputs.items, ...read.outputs];
      set({ busy: "", outputs: { state: "read", items, page: n, more: read.more, failure: "" } });
    } catch (reason) {
      set({ busy: "", outputs: { ...s.outputs, state: "failed", failure: why(reason) } });
    }
  }

  return {
    state: () => s,
    readOutputs: () => page(1),
    moreOutputs: () => page(s.outputs.page + 1),
    async wallpaper(choice) {
      if (s.busy) return;
      set({ busy: "wallpaper", failure: "" });
      try {
        await sheet.wallpaper(agentId, choice);
        await host.kept();
        set({ busy: "" });
      } catch (reason) {
        set({ busy: "", failure: why(reason) });
      }
    },
  };
}
