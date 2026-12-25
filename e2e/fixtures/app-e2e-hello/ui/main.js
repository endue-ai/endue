// The app e2e's test app (a copy of examples/app-hello-ui). `bridge: ok` tells a spec that the
// surface mounted and its bridge answered.
import { defineUiApp } from "@endue-ai/app-sdk";

defineUiApp({
  async mount({ bridge, state }) {
    const revision = new URL(window.location.href).searchParams.get("v") ?? "1";
    document.querySelector("[data-testid=revision]").textContent = `revision ${revision}`;

    const count = document.querySelector("[data-testid=count]");
    let value = state.get()?.count ?? 0;
    count.textContent = String(value);
    document.querySelector("button").addEventListener("click", () => {
      value += 1;
      state.set({ count: value });
      count.textContent = String(value);
    });

    // perm.query needs no permission, so this round trip works for every app.
    const { grants } = await bridge.call("perm.query", {});
    document.querySelector("[data-testid=bridge]").textContent =
      `bridge: ok, ${grants.length} grants`;
  },
});
