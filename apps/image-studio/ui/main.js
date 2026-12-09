import { byteSource, defineUiApp, startWorker } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { mountStudio } from "./studio.js";

defineUiApp({ mount: (ctx) => mountStudio(ctx, { byteSource, startWorker }) });
