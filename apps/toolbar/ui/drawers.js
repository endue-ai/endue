// The toolbar's drawers, built from app.list. Plain data in, plain data out, so it is tested
// without a DOM. A new drawer is one more function here and one more entry in `drawers`.

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ label: string, detail?: string, failure?: import("@endue-ai/ui").ErrorPanel }} Row
 * @typedef {{ id: string, title: string, summary: string, warning: boolean, note?: string,
 *   empty: string, rows: Row[] }} Drawer
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {[permission: string, label: string, scopeOf: (p: any, t: Say) => string[] | undefined]} Kind
 *   `label` is the id of the permission's words
 */

const nameOf = (/** @type {AppInfo} */ app) => app.manifest?.name || app.id;
const isOn = (/** @type {AppInfo} */ app) => app.status === "ready" && app.enabled;

/**
 * Apps on, off and failed. Failed ones come first; what is wrong, in the core's words, is in Details.
 * @param {AppInfo[]} apps
 * @param {Say} t
 * @returns {Drawer}
 */
export function appsDrawer(apps, t) {
  const failed = apps.filter((p) => p.status === "failed");
  const off = apps.filter((p) => p.status === "ready" && !p.enabled);
  const on = apps.filter(isOn).length;
  const counts = [t("apps.on", { count: on })];
  if (off.length > 0) counts.push(t("apps.off", { count: off.length }));
  if (failed.length > 0) counts.push(t("apps.failed", { count: failed.length }));
  return {
    id: "apps",
    title: t("apps.title"),
    summary: counts.join(" · "),
    warning: failed.length > 0,
    empty: t("apps.empty"),
    rows: [
      ...failed.map((p) => ({
        label: nameOf(p),
        failure: {
          title: t("apps.notLoaded"),
          ...(p.error && {
            error: p.error,
            cause: t("apps.notLoaded.cause"),
            fix: t("apps.notLoaded.fix"),
          }),
        },
      })),
      ...off.map((p) => ({ label: nameOf(p), detail: t("apps.off.row") })),
    ],
  };
}

/**
 * Permissions in plain words, most sensitive first, with how to show their scope.
 * @type {Kind[]}
 */
const KINDS = [
  ["perm:manage", "kind.permManage", () => []],
  ["computer:control", "kind.computerControl", (p) => p.apps ?? []],
  ["computer:see", "kind.computerSee", (p) => p.apps ?? []],
  ["system:control", "kind.systemControl", (p) => p.groups ?? []],
  ["system:read", "kind.systemRead", () => []],
  ["clipboard:read", "kind.clipboardRead", () => []],
  ["clipboard:write", "kind.clipboardWrite", () => []],
  ["app:manage", "kind.appManage", () => []],
  ["update:manage", "kind.updateManage", () => []],
  ["account:manage", "kind.accountManage", () => []],
  ["agents:manage", "kind.agentsManage", () => []],
  ["studio:manage", "kind.studioManage", () => []],
  ["memory:read", "kind.memoryRead", () => []],
  ["memory:write", "kind.memoryWrite", () => []],
  ["connector:manage", "kind.connectorManage", () => []],
  ["cmd:advise", "kind.cmdAdvise", () => []],
  [
    "shell:open",
    "kind.shellOpen",
    (p, t) => [
      ...(p.schemes ?? []).map((/** @type {string} */ value) => t("scope.scheme", { value })),
      ...(p.paths ?? []).map((/** @type {string} */ value) => t("scope.path", { value })),
    ],
  ],
  [
    "proc:spawn",
    "kind.procSpawn",
    (p, t) => [...(p.commands ?? []), ...(p.pty ? [t("scope.terminal")] : [])],
  ],
  ["fs:read", "kind.fsRead", (p) => p.paths],
  ["fs:write", "kind.fsWrite", (p) => p.paths],
  ["fs:work", "kind.fsWork", (p) => p.folders ?? []],
  ["search:system", "kind.searchSystem", () => []],
  ["net:fetch", "kind.netFetch", (p) => p.hosts],
  ["net:connect", "kind.netConnect", (p) => p.hosts],
  ["db:connect", "kind.dbConnect", (p) => p.hosts],
  ["web:browse", "kind.webBrowse", (p) => p.hosts ?? []],
  ["web:control", "kind.webControl", (p) => p.hosts ?? []],
  ["audio:capture", "kind.audioCapture", (p, t) => (p.wakeWord ? [t("scope.wakeWord")] : [])],
  [
    "data:read",
    "kind.dataRead",
    (p, t) => [
      t("scope.kinds", { value: p.kinds?.join(", ") ?? t("scope.all") }),
      t("scope.sources", { value: p.sources?.join(", ") ?? t("scope.all") }),
    ],
  ],
  ["settings:read", "kind.settingsRead", (p) => p.keys],
  ["log:read", "kind.logRead", () => []],
  ["events:subscribe", "kind.eventsSubscribe", (p) => p.names],
  ["cmd:invoke", "kind.cmdInvoke", (p) => p.ids],
  ["view:manage", "kind.viewManage", () => []],
  ["theme:manage", "kind.themeManage", () => []],
  ["search:read", "kind.searchRead", () => []],
  ["brain:converse", "kind.brainConverse", () => []],
  ["brain:ask", "kind.brainAsk", () => []],
  ["ui:notify", "kind.uiNotify", () => []],
  ["ui:surface", "kind.uiSurface", () => []],
];

/** Show fields of a permission introduced after this toolbar was released. */
const unknownScope = (/** @type {object} */ p) =>
  Object.entries(p)
    .filter(([key]) => key !== "permission")
    .map(
      ([key, value]) =>
        `${key}: ${Array.isArray(value) ? value.join(", ") : JSON.stringify(value)}`,
    );

/**
 * What the apps that are on may ask for, grouped by permission. These come from the manifests:
 * each one is still granted by the person at first use.
 * @param {AppInfo[]} apps
 * @param {Say} t
 * @returns {Drawer}
 */
export function accessDrawer(apps, t) {
  const on = apps.filter(isOn);
  /** @type {Row[]} */
  const rows = [];
  /** @type {Set<string>} */
  const known = new Set(KINDS.map(([permission]) => permission));
  const unknown = new Set(
    on.flatMap((app) =>
      (app.manifest?.permissions ?? [])
        .map((p) => p.permission)
        .filter((permission) => !known.has(permission)),
    ),
  );
  for (const [permission, label, scopeOf] of [
    ...KINDS,
    ...[...unknown].map((id) => /** @type {Kind} */ ([id, id, unknownScope])),
  ]) {
    const askers = on.flatMap((app) =>
      (app.manifest?.permissions ?? [])
        .filter((p) => p.permission === permission)
        .map((p) => {
          const scope = scopeOf(p, t) ?? [];
          return scope.length > 0 ? `${nameOf(app)} (${scope.join(", ")})` : nameOf(app);
        }),
    );
    if (askers.length > 0)
      rows.push({ label: known.has(permission) ? t(label) : label, detail: askers.join(", ") });
  }
  return {
    id: "access",
    title: t("access.title"),
    summary: rows.length > 0 ? t("access.count", { count: rows.length }) : t("access.none"),
    warning: false,
    note: t("access.note"),
    empty: t("access.empty"),
    rows,
  };
}

/**
 * Every drawer, in the order the panel shows them.
 * @param {AppInfo[]} apps
 * @param {Say} t
 * @returns {Drawer[]}
 */
export function drawers(apps, t) {
  return [appsDrawer(apps, t), accessDrawer(apps, t)];
}
