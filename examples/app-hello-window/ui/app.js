// The smallest app that says how its window opens (app.json's `window`). It shows its page's
// size, which is what the manifest asks for wherever the window opens, a counter kept in app
// state, and one bridge call. A move out of the canvas or back loads the page again: the count
// comes back from app state, as after a reload. It imports nothing from the SDK, so its test
// runs it on the SDK's test host.
export const app = {
  /** @param {import("@endue-ai/app-sdk").AppContext} ctx */
  async mount({ bridge, state }) {
    const size = /** @type {Element} */ (document.querySelector("[data-testid=size]"));
    const measure = () => {
      size.textContent = `${window.innerWidth} × ${window.innerHeight}`;
    };
    measure();
    window.addEventListener("resize", measure);

    const count = /** @type {Element} */ (document.querySelector("[data-testid=count]"));
    let value = /** @type {{ count: number } | undefined} */ (state.get())?.count ?? 0;
    count.textContent = String(value);
    /** @type {Element} */ (document.querySelector("desk-button")).addEventListener("click", () => {
      value += 1;
      state.set({ count: value });
      count.textContent = String(value);
    });

    // perm.query needs no permission, so this round trip works in both windows.
    const { grants } = await bridge.call("perm.query", {});
    /** @type {Element} */ (document.querySelector("[data-testid=bridge]")).textContent =
      `bridge: ok, ${grants.length} grants`;
  },
};
