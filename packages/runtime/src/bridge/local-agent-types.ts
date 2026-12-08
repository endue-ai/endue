import type {
  AgentsImportResult,
  AgentsProjectFilesResult,
  AgentsSessionsResult,
  AgentsTranscriptResult,
  CodexEffort,
  CodexModel,
  LocalAgent,
  LocalAgentAccess,
  LocalAgentId,
  LocalAgentRun,
  LocalAgentRunData,
  LocalAgentSessionSort,
  LocalAgentSortDirection,
  LocalAgentSource,
} from "@endue-ai/bridge";

/** Which sessions of a local agent, and one page of them (agents.sessions). */
export interface LocalSessionQuery {
  hideReviews?: boolean;
  from?: LocalAgentSource;
  project?: string;
  query?: string;
  sortBy?: LocalAgentSessionSort;
  direction?: LocalAgentSortDirection;
  offset?: number;
  limit?: number;
}

/** A work request to a local agent (agents.ask): new, or continuing `sessionId`. */
export interface LocalAsk {
  agent: LocalAgentId;
  prompt: string;
  sessionId?: string;
  fork?: boolean;
  images?: string[];
  /** A bridge path (`~/work/app`); the session's folder, else home, when absent. */
  cwd?: string;
  access?: LocalAgentAccess;
  model?: string;
  effort?: CodexEffort;
}

/** What the core reports about local agents: a step of a run, or an agent whose imports changed. */
export type LocalAgentEvent =
  | { kind: "run"; data: LocalAgentRunData }
  | { kind: "changed"; agent: LocalAgentId };

/**
 * The agent programs on this computer, as the core finds and reads them (agents.*, ADR 0110):
 * Claude Code and Codex, their sessions from their own files, imports into the desk, and runs.
 */
export interface LocalAgentsBridge {
  list(): Promise<LocalAgent[]>;
  pickImages?(): Promise<string[]>;
  archive?(sessionId: string, archived: boolean): Promise<void>;
  models?(): Promise<CodexModel[]>;
  projectFiles?(root: string, directory?: string): Promise<AgentsProjectFilesResult>;
  sessions(agent: LocalAgentId, query?: LocalSessionQuery): Promise<AgentsSessionsResult>;
  transcript(
    agent: LocalAgentId,
    sessionId: string,
    limit?: number,
  ): Promise<AgentsTranscriptResult>;
  import(
    agent: LocalAgentId,
    from: Exclude<LocalAgentSource, "desk">,
    sessionIds?: string[],
  ): Promise<AgentsImportResult>;
  ask(ask: LocalAsk): Promise<LocalAgentRun>;
  runs(agent?: LocalAgentId): Promise<LocalAgentRun[]>;
  stop(runId: string): Promise<LocalAgentRun>;
  /** Hear every run step and import; returns the unsubscribe. */
  onEvent(listener: (event: LocalAgentEvent) => void): () => void;
}
