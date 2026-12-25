import type { BridgeClient } from "@endue-ai/bridge";
import type { StudioShellBridge } from "@endue-ai/runtime";

/** Private account documents go through the core. No account token enters the renderer. */
export function documentClient(core: BridgeClient): NonNullable<StudioShellBridge["documents"]> {
  const scope = { permission: "studio:manage" } as const;
  return {
    people: (spaceId) => core.call("studio.documents.people", { spaceId, scope }),
    list: (spaceId, q) => core.call("studio.documents.list", { spaceId, scope, ...q }),
    get: (spaceId, documentId) => core.call("studio.documents.get", { spaceId, documentId, scope }),
    create: (spaceId, fields) =>
      core.call("studio.documents.create", { spaceId, scope, ...fields }),
    edit: (spaceId, documentId, { icon, ...fields }) =>
      core.call("studio.documents.edit", {
        spaceId,
        documentId,
        scope,
        ...fields,
        ...(icon === null ? { clearIcon: true } : icon === undefined ? {} : { icon }),
      }),
    settings: (spaceId, documentId, access) =>
      core.call("studio.documents.settings", { spaceId, documentId, scope, ...access }),
    history: (spaceId, documentId) =>
      core.call("studio.documents.history", { spaceId, documentId, scope }),
    revision: (spaceId, documentId, revision) =>
      core.call("studio.documents.revision", { spaceId, documentId, scope, revision }),
    restoreRevision: (spaceId, documentId, revision, base_revision) =>
      core.call("studio.documents.restoreRevision", {
        spaceId,
        documentId,
        scope,
        revision,
        base_revision,
      }),
    archive: (spaceId, documentId) =>
      core.call("studio.documents.archive", { spaceId, documentId, scope }),
    restore: (spaceId, documentId) =>
      core.call("studio.documents.restore", { spaceId, documentId, scope }),
    remove: async (spaceId, documentId) => {
      await core.call("studio.documents.remove", { spaceId, documentId, scope });
    },
  };
}
