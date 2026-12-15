import type {
  AccountLimits,
  AgentsImportResult,
  AgentsLimitsParams,
  AgentsProjectFilesResult,
  AgentsReporterInstallResult,
  AgentsReporterPlanResult,
  AgentsReporterRemoveResult,
  AgentsSessionsResult,
  AgentsTranscriptResult,
  AgentsUsageParams,
  AgentsUsageResult,
  CodexEffort,
  CodexModel,
  LocalAgent,
  LocalAgentAccess,
  LocalAgentAccount,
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
  /** The pending invocation this ask answers, when an agent made it: the run is that agent's. */
  invocationId?: string;
}

/** What agents.usage asks: a span on quarter hours, a grouping, and one agent or account. */
export type LocalUsageAsk = Omit<AgentsUsageParams, "scope">;

/** Which accounts agents.limits answers: every one, one program's, or one account. */
export type LocalLimitsAsk = Omit<AgentsLimitsParams, "scope">;

/** An account whose counted usage (agents.usage.changed) or limit windows moved. */
export interface LocalUsageMoved {
  agent: LocalAgentId;
  account: string;
}

/**
 * What the core reports about local agents: a step of a run, an agent whose imports changed, or
 * the accounts whose counted usage or limit windows moved.
 */
export type LocalAgentEvent =
  | { kind: "run"; data: LocalAgentRunData }
  | { kind: "changed"; agent: LocalAgentId }
  | { kind: "usage"; accounts: LocalUsageMoved[] }
  | { kind: "limits"; accounts: LocalUsageMoved[] };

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
  /** Each program's accounts on this computer (agents.accounts, #863). */
  accounts?(): Promise<LocalAgentAccount[]>;
  /** The tokens counted from the programs' session files (agents.usage). */
  usage?(ask: LocalUsageAsk): Promise<AgentsUsageResult>;
  /** Keep the person's label for an account; without one the program's own comes back. */
  labelAccount?(agent: LocalAgentId, account: string, label?: string): Promise<LocalAgentAccount>;
  /** Each account's limit windows as its program stated them (agents.limits, #864). */
  limits?(ask?: LocalLimitsAsk): Promise<AccountLimits[]>;
  /** The settings file before and after the limits reporter would go in or out; writes nothing. */
  reporterPlan?(agent: LocalAgentId, account: string): Promise<AgentsReporterPlanResult>;
  /** Install the reporter: the person's yes to the plan whose `before` they read. */
  reporterInstall?(
    agent: LocalAgentId,
    account: string,
    before: string,
  ): Promise<AgentsReporterInstallResult>;
  /** Take the reporter out, giving the settings file back. */
  reporterRemove?(agent: LocalAgentId, account: string): Promise<AgentsReporterRemoveResult>;
  /** Hear every run step and import; returns the unsubscribe. */
  onEvent(listener: (event: LocalAgentEvent) => void): () => void;
}
