// The studio opened on its page: its commands registered, then what it keeps read. A command that
// opens the app waits for that (untilRead): answered before, it would find no collection, and an
// import would save the list of open collections with its own alone.
import { untilRead } from "@endue-ai/app-sdk";
import { wireCommands } from "./commands.js";
import { createStudio } from "./studio.js";

/** @param {import("@endue-ai/app-sdk").AppContext} ctx @param {Document} doc */
export function openStudio(ctx, doc) {
  const studio = createStudio(ctx, doc);
  const { commands, read } = untilRead(ctx.commands);
  wireCommands({ commands, surface: ctx.surface }, studio.S);
  return { studio, ready: read(() => studio.start()) };
}
