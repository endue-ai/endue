// The Database app: a client for PostgreSQL, MySQL / MariaDB and SQLite on one surface, through
// their own command-line clients. It uses only the public SDK and bridge API, exactly as a community
// app would. What a client printed is read in a worker (output-worker.js, #38), and SQL is parsed
// by PostgreSQL's grammar in a worker of its own (sql/parse/worker.js, ADR 0283). A large ER diagram is
// laid out in a worker too, and drawn as an image by the page (features/diagram/, PG-55).
import { CommandFailed, defineUiApp, startWorker, untilRead } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createChartPage, provideChartPage } from "./chart/page.js";
import { platformOf } from "./clients.js";
import { createDatabase } from "./database.js";
import { createDatabaseDrops } from "./dnd.js";
import { createPlanReader } from "./explain/reader.js";
import { createImager } from "./features/diagram/image.js";
import { provideImager } from "./features/diagram/imager.js";
import { provideLayoutWorker } from "./features/diagram/layout-client.js";
import { createOutputReader } from "./output-client.js";
import { provideSqlParser } from "./sql/parse/client.js";
import { loadLanguage } from "./strings/index.js";
import { followLanguage } from "./strings/markup.js";
import { speaking } from "./strings/workers.js";
import { createView } from "./view.js";
import { createDropView } from "./view-dnd.js";

defineElements();
const start = speaking(startWorker);
// Its worker starts on the first parse.
provideSqlParser(start);
provideLayoutWorker(start);
provideImager(createImager(document));
provideChartPage(createChartPage(document));

defineUiApp({
  async mount(ctx) {
    // The words in the desk's language (ui/strings/, PG-108).
    await loadLanguage(ctx.messages.language());
    /** @type {Record<string, (...args: unknown[]) => unknown> | undefined} */
    let app;
    const view = createView(document, (action, ...args) => app?.[action]?.(...args), undefined, {
      startWorker: start,
    });
    const database = createDatabase(ctx, view, {
      cancelled: (message) => new CommandFailed("endue.database.run", "cancelled", message),
      platform: platformOf(navigator.platform),
      output: (onBusy) => createOutputReader(start, { onBusy }),
      plans: createPlanReader(start),
      startWorker: start,
      untilRead,
    });
    app = /** @type {Record<string, (...args: unknown[]) => unknown>} */ (
      /** @type {unknown} */ (database)
    );
    createDatabaseDrops(ctx, database, createDropView(document, ctx.dnd, database, view));
    followLanguage(document, database.redraw);
    ctx.messages.onChange((language) => loadLanguage(language));
  },
});
