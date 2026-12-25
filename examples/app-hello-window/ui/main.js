// The app's entry: it connects the app in ./app.js to the desk. The same page runs in a
// window on the canvas and in an OS window of its own; nothing here tells the two apart.
import { defineUiApp } from "@endue-ai/app-sdk";
// The elements define themselves on import; the page uses <desk-button>.
import "@endue-ai/ui";
import { app } from "./app.js";

defineUiApp(app);
