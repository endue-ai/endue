// The shell page's ?made=1 app (#1999, ADR 0947): an app Eris made, as desk.eris.app.make saves it
// (src/eris-make/model.ts), with two commands its page answers. The shell installs its manifest and
// the fixture server (vite.config.ts) serves its page, both from here. Never shipped.
import type { AppManifest, AppSaveFile } from "@endue-ai/bridge";
import { appOf, readMake } from "../../src/eris-make/model";

export const MADE = "local.todo";

/** Her script: the handlers first, before any await, as the make tool tells her. */
const JS = `
const list = document.getElementById("tasks");
const tasks = [];
const draw = () =>
  list.replaceChildren(...tasks.map((text) => Object.assign(document.createElement("li"), { textContent: text })));
desk.on("add-task", async (args) => {
  const text = (args && args.text) || "New task";
  if (text.length > 80) throw new Error("A task is at most 80 characters.");
  tasks.push(text);
  await desk.save("tasks", tasks);
  draw();
  return { added: text, count: tasks.length };
});
desk.on("count", () => ({ count: tasks.length }));
tasks.push(...(await desk.load("tasks", [])));
draw();
`;

/** The app as app.save gets it: its manifest and its one page. */
export function made(): { manifest: AppManifest; files: AppSaveFile[] } {
  const args = readMake({
    name: "Todo",
    id: "todo",
    html: '<ul id="tasks"></ul>',
    js: JS,
    commands: [
      {
        name: "add-task",
        title: "Add a task",
        description: "Adds a task to the list and answers how many there are.",
        args: { type: "object", properties: { text: { type: "string" } } },
      },
      { name: "count", title: "Count the tasks" },
    ],
  });
  return appOf(args, MADE, "en", { width: 480, height: 560, icon: "tasks" });
}
