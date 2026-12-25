// The smallest UI app's entry: it connects the app in ./app.js to the desk. Edit either
// file while `just dev` runs: only this surface reloads, and the count comes back because it lives
// in app state, not in the page.
import { defineUiApp } from "@endue-ai/app-sdk";
// The elements define themselves on import; the page uses <desk-button>.
import "@endue-ai/ui";
import { app } from "./app.js";

defineUiApp(app);
