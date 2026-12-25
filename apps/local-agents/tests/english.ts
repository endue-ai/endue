// Imported by the tests that read the app's words without mounting it: they ask the English
// catalog, as an English desk does.
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { useMessages } from "../ui/say.js";
import { catalogs } from "./harness";

const messages = messagesFor({
  language: "en",
  folder: "messages",
  load: async (path) => catalogs[path.replace(/^messages\/|\.json$/g, "") as "en"],
});
await messages.ready;
useMessages(messages);
