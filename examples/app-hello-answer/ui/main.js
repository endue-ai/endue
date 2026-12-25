// The entry: the elements define themselves on import (<desk-universal-view>, <desk-icon>), then the
// app in ./app.js connects to the desk.
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { app } from "./app.js";

defineUiApp(app);
