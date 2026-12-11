// Hand gestures in front of the camera (ADR 0510): the core tracks the hands (hands.start,
// hands.frame) and acts with the system pointer (hands.pointer), for the runtime alone.
import type { BridgeClient } from "@endue-ai/bridge";
import type { HandsHost } from "@endue-ai/runtime";

export function handsHost(core: BridgeClient): HandsHost {
  return {
    async start(onFrame, onEnded, fps) {
      let live = true;
      const off = core.onEvent((event) => {
        if (!live) return;
        if (event.event === "hands.frame") onFrame(event.data);
        else if (event.event === "hands.ended") {
          live = false;
          off();
          onEnded(event.data.reason);
        }
      });
      try {
        await core.call("hands.start", fps === undefined ? {} : { fps });
      } catch (error) {
        live = false;
        off();
        throw error;
      }
      return {
        async stop() {
          if (!live) return;
          live = false;
          off();
          await core.call("hands.stop", {});
        },
      };
    },
    async pointer(act, x, y, lines) {
      await core.call("hands.pointer", { act, x, y, ...(lines === undefined ? {} : { lines }) });
    },
  };
}
