// The smallest UI app: a counter kept in app state, so it survives hot reloads, and one
// bridge call. It imports nothing from the SDK, so its test runs it on the SDK's test host.
export const app = {
  /** @param {import("@endue-ai/app-sdk").AppContext} ctx */
  async mount({ bridge, state }) {
    const revision = new URL(window.location.href).searchParams.get("v") ?? "1";
    /** @type {Element} */ (document.querySelector("[data-testid=revision]")).textContent =
      `revision ${revision}`;

    const count = /** @type {Element} */ (document.querySelector("[data-testid=count]"));
    let value = /** @type {{ count: number } | undefined} */ (state.get())?.count ?? 0;
    count.textContent = String(value);
    /** @type {Element} */ (document.querySelector("desk-button")).addEventListener("click", () => {
      value += 1;
      state.set({ count: value });
      count.textContent = String(value);
    });

    // perm.query needs no permission, so this round trip works for every app.
    const { grants } = await bridge.call("perm.query", {});
    /** @type {Element} */ (document.querySelector("[data-testid=bridge]")).textContent =
      `bridge: ok, ${grants.length} grants`;
  },
};
