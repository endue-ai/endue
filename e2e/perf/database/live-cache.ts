// The app's schema cache (PG-06) on the live server through the desk core's sessions, as
// apps/database/tests/complete-live.test.ts builds it: what completion and the problems read.

import { nodeBridge } from "../../../apps/database/tests/node-bridge";
import { inProcessOutput } from "../../../apps/database/tests/output";
import { memoryStore } from "../../../apps/database/tests/schema-cache-helpers";
import { createClients } from "../../../apps/database/ui/clients.js";
import { parseUri } from "../../../apps/database/ui/connections.js";
import { createSessions } from "../../../apps/database/ui/engines/pg-session.js";
import { createExecutor } from "../../../apps/database/ui/execute.js";
import { createRunner } from "../../../apps/database/ui/run.js";
import { createSchemaCache } from "../../../apps/database/ui/schema-cache/index.js";
import { fromValues } from "../../../apps/database/ui/settings.js";
import { URI } from "./live";

export function liveCache() {
  const { password } = parseUri(URI);
  const bridge = nodeBridge();
  const runner = createRunner(bridge);
  const settings = fromValues({});
  const executor = createExecutor({
    runner,
    output: inProcessOutput(),
    clients: createClients(runner, () => settings),
    sessions: createSessions(bridge),
    settings: () => settings,
    confirm: async () => true,
    passwords: { get: () => password, set: () => {}, ask: async () => undefined },
    cancelled: (message) => new Error(message),
  });
  return createSchemaCache({
    execute: (c, sql, options) => executor.execute(c, sql, options),
    store: memoryStore(),
    systemSchemas: () => false,
    changed: () => {},
  });
}
