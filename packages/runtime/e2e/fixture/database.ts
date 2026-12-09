// Test page: endue.database (apps/database) over the desk.* policies on the browser stub, with a
// saved SQLite connection and proc.spawn answered by the app's scripted sqlite3 over a fixture
// database (apps/database/tests/fixtures.ts: people, orders, and staff with a team), a saved
// PostgreSQL connection whose scripted server (db.*, the stub's sessions) has one table of typed
// columns (items, fixtures-pg.ts), one whose server answers the maintenance form
// (maintenance-fixture.ts), the activity view (activity-fixture.ts), EXPLAIN with fixture plans
// (fixture-plans.ts) and the reads and DDL of the explorer's operations on objects
// (objects-fixture.ts), one whose server answers the server overview (overview-fixture.ts), one
// whose server answers the schema cache with a small store and a schema of 500 tables and 1,000
// foreign keys for the ER diagram (diagram-fixture.ts), the routine forms' functions and
// procedures on every PostgreSQL connection (routine-fixture.ts), one whose server answers the
// value search over two schemas of tables (search-fixture.ts) and the source search's definitions
// there (source-search-fixture.ts), the map's parcels and twenty
// thousand squares as geometry values on every PostgreSQL connection (geo-fixture.ts), the roles,
// ACLs, policies and default privileges of the privileges panel on every PostgreSQL connection
// (privileges-fixture.ts), `select * from many` on the SQLite one with 500 rows of 240 columns
// (120,000 cells, past the 100,000 a copy asks first at: database-clipboard.spec.ts), and fs.* over a
// folder in memory with one .sql file (`window.__files`, what saves and exports wrote). dialog.save answers a place in ~/Pictures for an image and the
// backup's place otherwise; a backup's save and open dialogs, and the scripted pg_dump and
// pg_restore, are backup-fixture.ts's. A connections file waits in ~/Transfer for an import, whose
// open dialog answers it; an export's save dialog answers a place there. fixture-pg's server has more
// databases (databases-fixture.ts, PG-13) and answers a join of orders and people with its columns'
// origins (edit-joins-fixture.ts, PG-45), and copies its items in and out through standard input
// and output into ~/Downloads (copy-fixture.ts, PG-23). Never shipped.
import { type AppManifest, type BridgeEvent, StubError, type StubHandlers } from "@endue-ai/bridge";
import databaseManifest from "../../../../apps/database/app.json";
import {
  ACTIVITY_CONNECTION,
  activityServer,
} from "../../../../apps/database/tests/activity-fixture";
import { assistAnswer } from "../../../../apps/database/tests/assist-fixture";
import { backupHandlers } from "../../../../apps/database/tests/backup-fixture";
import type { Script } from "../../../../apps/database/tests/clients";
import { stockScript } from "../../../../apps/database/tests/compare-fixture";
import { schemaCompareServer } from "../../../../apps/database/tests/compare-schema-fixture";
import {
  COPY_IN_FILE,
  COPY_IN_TEXT,
  copyScript,
} from "../../../../apps/database/tests/copy-fixture";
import { withDatabases } from "../../../../apps/database/tests/databases-fixture";
import { DIAGRAM_CONNECTION, diagramServer } from "../../../../apps/database/tests/diagram-fixture";
import { editJoinsScript } from "../../../../apps/database/tests/edit-joins-fixture";
import { exportAllScript } from "../../../../apps/database/tests/export-all-fixture";
import {
  FIXTURE_CONNECTION,
  FIXTURE_PG_CONNECTION,
  fixtureScript,
  procHandlers,
} from "../../../../apps/database/tests/fixtures";
import { geoServer } from "../../../../apps/database/tests/geo-fixture";
import { maintenanceServer } from "../../../../apps/database/tests/maintenance-fixture";
import { objectsServer } from "../../../../apps/database/tests/objects-fixture";
import {
  OVERVIEW_CONNECTION,
  overviewServer,
} from "../../../../apps/database/tests/overview-fixture";
import { paramsHandlers } from "../../../../apps/database/tests/params-fixture";
import { privilegesServer } from "../../../../apps/database/tests/privileges-fixture";
import { renameServer } from "../../../../apps/database/tests/refactor-fixture";
import { routineServer } from "../../../../apps/database/tests/routine-fixture";
import { SEARCH_CONNECTION, searchServer } from "../../../../apps/database/tests/search-fixture";
import { showServer } from "../../../../apps/database/tests/session-options-fixture";
import { sourceServer } from "../../../../apps/database/tests/source-search-fixture";
import { tableDesignServer } from "../../../../apps/database/tests/table-design-fixture";
import { transferServer } from "../../../../apps/database/tests/transfer-fixture";
import "../../src/desk.css";
import { browserCore, memoryStore } from "../../src/bridge/core";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";

const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

let emit: (event: BridgeEvent) => void = () => {};
const TRANSFER = "~/Transfer/team-connections.json";
const files: Record<string, string> = {
  "~/queries/report.sql": "select * from orders;\n",
  [COPY_IN_FILE]: COPY_IN_TEXT,
  [TRANSFER]: `${JSON.stringify({
    format: "endue.database.connections",
    version: 1,
    exported: "2026-11-22T09:00:00.000Z",
    connections: [
      { ...FIXTURE_CONNECTION, tag: "staging", readOnly: true },
      {
        ...FIXTURE_CONNECTION,
        id: "c-team-reports",
        name: "team reports",
        file: "~/reports.db",
        group: "Team",
        color: "chart-3",
      },
      { ...FIXTURE_CONNECTION, id: "c-team-wh", name: "Warehouse", file: "~/warehouse.db" },
    ],
  })}\n`,
};
(window as unknown as { __files: Record<string, string> }).__files = files;
const fsHandlers: StubHandlers = {
  "fs.read": ({ path, offset, length, encoding }) => {
    const text = files[path];
    if (text === undefined) throw new StubError("not_found", `${path}: no such file`);
    const bytes = new TextEncoder().encode(text);
    const part = bytes.subarray(
      offset ?? 0,
      length === undefined ? undefined : (offset ?? 0) + length,
    );
    const content =
      encoding === "base64" ? btoa(String.fromCharCode(...part)) : new TextDecoder().decode(part);
    return { content, encoding: encoding ?? "utf8", size: bytes.length };
  },
  // A chunk appends (ADR 0356); a write waits while `window.__copyHold` holds it (PG-23's shots).
  "fs.write": async ({ path, content, append }) => {
    await (window as unknown as { __copyHold?: Promise<void> }).__copyHold;
    files[path] = append ? `${files[path] ?? ""}${content}` : content;
    return { bytesWritten: content.length };
  },
  "fs.watch": () => ({ watchId: "w-fixture" }),
  // A whole export's temporary file takes its name at the end, or goes (PG-64).
  "fs.rename": ({ from, to }) => {
    if (to in files) throw new StubError("already_exists", `${to}: already there`);
    files[to] = files[from] ?? "";
    delete files[from];
    return { crossedDevices: false };
  },
  "fs.trash": ({ path }) => {
    delete files[path];
    return {};
  },
};
// Built when it is first asked for: 500 rows (a console's default limit) of 240 columns (#504).
let many: string[][] | undefined;
const manyRows: (next: Script) => Script = (next) => (sql, env) => {
  if (!/^select \* from many\b/iu.test(sql.trim())) return next(sql, env);
  many ??= [
    ["n", ...Array.from({ length: 239 }, (_, c) => `c${c + 2}`)],
    ...Array.from({ length: 500 }, (_, i) => [`${i + 1}`, ...Array(239).fill(`${i % 10}`)]),
  ];
  return { rows: many };
};
// sqlite3 runs scripted; backupHandlers adds pg_dump and pg_restore in front of it.
// `stock` changes from one read to the next, for the comparison (compare-fixture.ts).
// A join of orders and people with its columns' origins (edit-joins-fixture.ts, PG-45).
const joins = editJoinsScript(fixtureScript);
const procs = procHandlers(stockScript(manyRows(fixtureScript)), (event) => emit(event));
const backup = backupHandlers(
  files,
  procs["proc.spawn"] as NonNullable<StubHandlers["proc.spawn"]>,
);
const backupSave = backup["dialog.save"] as NonNullable<StubHandlers["dialog.save"]>;
const backupOpen = backup["dialog.open"] as NonNullable<StubHandlers["dialog.open"]>;
const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, databaseManifest as AppManifest],
  store: memoryStore({
    connections: [
      FIXTURE_CONNECTION,
      FIXTURE_PG_CONNECTION,
      ACTIVITY_CONNECTION,
      OVERVIEW_CONNECTION,
      DIAGRAM_CONNECTION,
      SEARCH_CONNECTION,
    ],
    // The .sql file runs on the fixture connection, so opening it asks for none.
    "sql-files": [{ path: "~/queries/report.sql", connection: FIXTURE_CONNECTION.id }],
  }),
  handlers: {
    ...procs,
    // The privileges panel's and the map's statements answer first, exactly; then the diagram's
    // connection and the value search's, each by its database; the table form, the routine forms
    // and the overview answer their own statements exactly, then the maintenance form its own and
    // the objects feature its own, before the activity view's looser matches.
    // fixture-pg's other databases answer before all of them (PG-13), then the schema comparison's
    // reads, which carry their own marker (PG-53).
    // Innermost, `SHOW` answers each session's own settings (session-options-fixture.ts, PG-12).
    // A check and bound values on `orders` answer outermost, where the bound values reach (PG-21).
    ...paramsHandlers(
      withDatabases(
        schemaCompareServer(
          privilegesServer(
            geoServer(
              diagramServer(
                sourceServer(
                  searchServer(
                    tableDesignServer(
                      routineServer(
                        overviewServer(
                          maintenanceServer(
                            objectsServer(
                              activityServer(
                                renameServer(
                                  showServer(exportAllScript(transferServer(copyScript(joins)))),
                                ),
                              ).script,
                            ).script,
                          ).script,
                        ),
                      ).script,
                    ).script,
                  ),
                  { materialized: false },
                ),
              ),
            ),
          ).script,
        ).script,
      ),
      (event) => emit(event),
    ),
    ...fsHandlers,
    ...backup,
    // An exported image goes to ~/Pictures, exported connections to ~/Transfer; anything else is
    // the backup's to place.
    // A COPY's rows go to ~/Downloads (PG-23).
    "dialog.save": (params, caller) =>
      /^Save the rows of the COPY/u.test(params.title ?? "")
        ? { cancelled: false, path: `~/Downloads/${params.suggestedName}` }
        : /\.(?:svg|png)$/u.test(params.suggestedName ?? "")
          ? { cancelled: false, path: `~/Pictures/${params.suggestedName}` }
          : /\.json$/u.test(params.suggestedName ?? "")
            ? { cancelled: false, path: `~/Transfer/${params.suggestedName}` }
            : backupSave(params, caller),
    "dialog.open": (params, caller) =>
      /connections/u.test(params.title ?? "")
        ? { cancelled: false, paths: [TRANSFER] }
        : /the COPY on/u.test(params.title ?? "")
          ? { cancelled: false, paths: [COPY_IN_FILE] }
          : backupOpen(params, caller),
  },
  open: () => {},
  // Eris in a console answers from a script (assist-fixture.ts, PG-90).
  ask: assistAnswer,
});
emit = (event) => core.stub.emit(event);
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: core.client,
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub: core.stub, commands: [] };
void openApps(runtime);
