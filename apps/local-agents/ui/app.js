// The app put together on a context and a view: the controller, the chat and compare, the
// board's work and the commands. main.js calls it with the DOM view; the tests with a recording one.

import { createApp } from "./agents.js";
import { wireCommands } from "./commands.js";
import { useMessages } from "./say.js";
import { createTalk } from "./talk.js";
import { createTasks } from "./tasks.js";

/**
 * @param {Parameters<typeof createApp>[0] & Pick<import("@endue-ai/app-sdk").AppContext, "messages">} ctx
 * @param {import("./agents.js").View} view
 * @param {Parameters<typeof createApp>[2]} [options]
 */
export function startApp(ctx, view, options = {}) {
  useMessages(ctx.messages);
  view.words?.();
  const app = createApp(ctx, view, options);
  // A change of language words the page again, then draws what it shows.
  ctx.messages.onChange(() => {
    view.words?.();
    app.paint();
  });
  const talk = createTalk(app);
  const tasks = createTasks(app);
  const actions = wireCommands(ctx, app, talk, tasks);
  return { app, talk, tasks, actions };
}
