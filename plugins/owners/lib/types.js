// The shapes the readers answer and the join takes and gives.

/**
 * A process. `tty` is null when it holds no terminal, `started` is the computer's own time without
 * a zone, `cpu` a percentage, `rss` kilobytes, `masked` how many values `command` hides. A pid may
 * be used again: a process is its pid together with `started`.
 * @typedef {{ pid: number, ppid: number, pgid: number, session: number, tty: string | null,
 *   user: string, started: string, cpu: number, rss: number, command: string,
 *   masked: number }} Process
 */

/** A process's working folder, null when it cannot be read. @typedef {{ pid: number, folder: string | null }} Folder */

/**
 * A TCP socket that listens. `address` is `*` for every address; `pid` is null when the socket is
 * another user's, whose processes the system does not name.
 * @typedef {{ pid: number | null, address: string, port: number }} Listener
 */

/**
 * A work tree. `repository` is the main work tree's folder (a bare repository's own), the same for
 * every work tree of it; `branch` is null when none is checked out; `linked` is a linked worktree.
 * @typedef {{ root: string, repository: string, branch: string | null, linked: boolean }} Project
 */

/**
 * What started a process: its `kind` and what that kind carries.
 * - `run`: `runId`, `agent`, `sessionId?`
 * - `agent`: `program`, `pid`, `session?`
 * - `terminal`: `session`, `title`
 * - `container`: `container`, `image`, `stack?`
 * - `app`: `name`
 * - `shell`: `terminal`, the program that opened the terminal, or null
 * - `system`: `user`
 * - `unknown`: nothing
 * @typedef {{ kind: "run" | "agent" | "terminal" | "container" | "app" | "shell" | "system" | "unknown",
 *   runId?: string, agent?: string, sessionId?: string, program?: string, pid?: number,
 *   session?: string, title?: string, container?: string, image?: string, stack?: string,
 *   name?: string, terminal?: string | null, user?: string }} Owner
 */

/**
 * Why nothing holds a process any more. `since` is the time of the first sample in which the rule
 * held; `was` the owner it had, for `owner-ended`.
 * @typedef {{ rule: "owner-ended" | "project-listener", since: string, was?: Owner }} Left
 */

/**
 * A process and what is known of it. A key whose source was not given is not there.
 * @typedef {Process & { folder?: string | null, project?: Project,
 *   listens?: Array<{ address: string, port: number }>, owner: Owner, left?: Left }} Row
 */

/**
 * What one join keeps for the next, by pid and start time. Plain JSON, the caller's to keep.
 * @typedef {Record<string, { was?: Owner, left?: { rule: Left["rule"], since: string } }>} History
 */

/**
 * One sample. `platform` is `macos` or `linux`; `user` the person, as the readers' programs ran;
 * `at` the sample's time (ISO 8601). `foldersOf` names the pids the folders were asked for, when
 * not every process's. `projects` is what git answered by folder, `tools` the macOS check's answer.
 * Runs, terminals, containers and sessions are rows of the commands that answer them; `agents`
 * adds names to the agent programs; `history` is what the join before this one answered.
 * @typedef {{ platform?: string, user: string, at: string, processes: Process[],
 *   folders?: Folder[], foldersOf?: number[], listeners?: Listener[],
 *   projects?: Record<string, Project | null>, tools?: boolean,
 *   runs?: Array<{ runId: string, agent: string, sessionId?: string, pid?: number }>,
 *   terminals?: Array<{ session: string, title: string, pid?: number }>,
 *   containers?: Array<{ name: string, image: string, stack?: string, ports: string[] }>,
 *   sessions?: Array<{ id: string, agent: string, cwd: string, updatedAt: string }>,
 *   agents?: string[], history?: History }} Sample
 */

/**
 * `unheld` are the listeners no process of the sample holds, such as a container's published port
 * that the engine's own user holds. `steps` is how much work the join did.
 * @typedef {{ unsupported?: true, sources: string[],
 *   projects: "read" | "not-read" | "no-developer-tools", processes: Row[],
 *   unheld: Array<{ address: string, port: number, owner: Owner }>, history: History,
 *   steps: number }} Answer
 */

/**
 * A program of the system, the environment its answer is read in, its arguments and what its
 * answer says. The plugin that imports the library runs it.
 * @template T
 * @typedef {{ program: string, env: Record<string, string>,
 *   args: (options?: { pids?: number[], port?: number, folder?: string }) => string[],
 *   parse: (text: string) => T }} Reader
 */

export {};
