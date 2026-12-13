/**
 * An agent's documents on the browser stub (ADR 0746; fixtures and the dev page, never shipped), as
 * the core's studio.knowledge.* answer: the first collection's documents, text added or saved as a
 * new version, a document used or not, archived or restored, deleted, and one version's text. Each
 * change checks the document's version, as endue AI does. Only the shell may. Miso has one document.
 */
import { StubError, type StubHandlers, type StudioDocument } from "@endue-ai/bridge";

/** A document and the text of each of its versions, by version id. */
export interface StubDocument {
  document: StudioDocument;
  texts: Record<string, { title: string; content: string; versionNo: number }>;
}

/** Documents by agent id, the newest change first; tests edit them in place. */
export type StudioKnowledge = Record<string, StubDocument[]>;

export function sampleKnowledge(agentId: string, at: string): StudioKnowledge {
  return {
    [agentId]: [
      {
        document: {
          id: "kd_sample1",
          title: "Refund policy 2026",
          state: "searchable",
          enabled: true,
          archived: false,
          version: 1,
          versionNo: 1,
          searchableNo: 1,
          latestVersionId: "kd_sample1_v1",
          updatedAt: at,
        },
        texts: {
          kd_sample1_v1: {
            title: "Refund policy 2026",
            content: "Refunds within 14 days of purchase, to the card that paid.",
            versionNo: 1,
          },
        },
      },
    ],
  };
}

export function knowledgeHandlers(
  knowledge: StudioKnowledge,
  gate: (caller: string | undefined) => void,
  at: () => string,
): StubHandlers {
  const shell = (caller: string | undefined) => {
    gate(caller);
    if (caller !== "desk")
      throw new StubError("permission_denied", "only the shell reads documents");
  };
  const find = (agentId: string, documentId: string, version: number) => {
    const found = knowledge[agentId]?.find((d) => d.document.id === documentId);
    if (!found) throw new StubError("not_found", "document not found");
    if (found.document.version !== version)
      throw new StubError("already_exists", "the document changed meanwhile");
    return found;
  };
  const words = (title: string, content: string) => {
    if (!title.trim() || !content.trim())
      throw new StubError("invalid_params", "a document has a title and text");
    if (new TextEncoder().encode(content).length > 512 * 1024)
      throw new StubError("invalid_params", "A document's text has 1 byte to 512 KB");
  };
  let made = 0;
  return {
    "studio.knowledge.list": ({ agentId }, caller) => {
      shell(caller);
      return { documents: structuredClone((knowledge[agentId] ?? []).map((d) => d.document)) };
    },
    "studio.knowledge.add": ({ agentId, title, content }, caller) => {
      shell(caller);
      words(title, content);
      made += 1;
      const id = `kd_made${made}`;
      const version = `${id}_v1`;
      const document: StudioDocument = {
        id,
        title: title.trim(),
        state: "searchable",
        enabled: true,
        archived: false,
        version: 1,
        versionNo: 1,
        searchableNo: 1,
        latestVersionId: version,
        updatedAt: at(),
      };
      knowledge[agentId] = [
        { document, texts: { [version]: { title: title.trim(), content, versionNo: 1 } } },
        ...(knowledge[agentId] ?? []),
      ];
      return { added: true };
    },
    "studio.knowledge.save": ({ agentId, documentId, title, content, version }, caller) => {
      shell(caller);
      words(title, content);
      const found = find(agentId, documentId, version);
      const no = (found.document.versionNo ?? 0) + 1;
      const id = `${documentId}_v${no}`;
      found.texts[id] = { title: title.trim(), content, versionNo: no };
      Object.assign(found.document, {
        title: title.trim(),
        version: version + 1,
        versionNo: no,
        searchableNo: no,
        latestVersionId: id,
        updatedAt: at(),
      });
      return { saved: true };
    },
    "studio.knowledge.update": ({ agentId, documentId, enabled, archived, version }, caller) => {
      shell(caller);
      if ((enabled === undefined) === (archived === undefined))
        throw new StubError("invalid_params", "Change one thing at a time: enabled or archived.");
      const found = find(agentId, documentId, version);
      const d = found.document;
      if (enabled !== undefined) d.enabled = enabled;
      if (archived !== undefined) d.archived = archived;
      d.state = d.archived ? "archived" : d.enabled ? "searchable" : "excluded";
      d.version = version + 1;
      d.updatedAt = at();
      return { document: structuredClone(d) };
    },
    "studio.knowledge.remove": ({ agentId, documentId, version }, caller) => {
      shell(caller);
      find(agentId, documentId, version);
      knowledge[agentId] = (knowledge[agentId] ?? []).filter((d) => d.document.id !== documentId);
      return { removed: true };
    },
    "studio.knowledge.read": ({ agentId, documentId, versionId }, caller) => {
      shell(caller);
      const text = knowledge[agentId]?.find((d) => d.document.id === documentId)?.texts[versionId];
      if (!text) throw new StubError("not_found", "version not found");
      return structuredClone(text);
    },
  };
}
