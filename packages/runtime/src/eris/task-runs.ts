/**
 * Which of her tasks, and which call, a desk command of hers is (ADR 0758). Her turns run side by
 * side (ADR 0727), and the desk hears a built-in she runs (`Commands.watchRuns`), and a computer
 * call (`watchApps`), with its arguments
 * but not its turn, while each turn's steps say the command but not the arguments. A turn's calls
 * start in order, even those that then run together (ADR 0776), and the core tells a call's step
 * before it starts it, so a run is the oldest open call of that command; a run heard before its step
 * waits for it. Pure.
 */

/** Runs kept while no step has claimed them yet: the person's own runs are never claimed. */
const KEPT_UNCLAIMED = 8;

/** What is done with a run once its task is known: at once, or as soon as it is. */
export class RunSlot<T> {
  #owner: T | undefined;
  #call: string | undefined;
  #known = false;
  #queued: Array<(owner: T, call?: string) => void> = [];

  /** Do `act` for the run's task, and the call of the task's it is. */
  do(act: (owner: T, call?: string) => void): void {
    if (this.#known) act(this.#owner as T, this.#call);
    else this.#queued.push(act);
  }

  claim(owner: T, call?: string): void {
    this.#owner = owner;
    this.#call = call;
    this.#known = true;
    const queued = this.#queued;
    this.#queued = [];
    for (const act of queued) act(owner, call);
  }
}

export class RunMatcher<T> {
  readonly #calls: Array<{ command: string; callId: string; owner: T }> = [];
  readonly #runs: Array<{ command: string; slot: RunSlot<T> }> = [];

  /** A call of `owner`'s went out: a run of `command` heard before it is its own. */
  call(owner: T, command: string, callId: string): void {
    const at = this.#runs.findIndex((r) => r.command === command);
    if (at >= 0) {
      const [run] = this.#runs.splice(at, 1);
      run?.slot.claim(owner, callId);
      return;
    }
    this.#calls.push({ command, callId, owner });
  }

  /** The call came back: most of the apps' commands are never heard as a run, so it waits no longer. */
  ended(callId: string, owner?: T): void {
    const at = this.#calls.findIndex(
      (c) => c.callId === callId && (owner === undefined || owner === c.owner),
    );
    if (at >= 0) this.#calls.splice(at, 1);
  }

  /** The desk runs `command` for her: the slot of the task it belongs to. */
  run(command: string): RunSlot<T> {
    const slot = new RunSlot<T>();
    const at = this.#calls.findIndex((c) => c.command === command);
    if (at >= 0) {
      const [call] = this.#calls.splice(at, 1);
      if (call) slot.claim(call.owner, call.callId);
      return slot;
    }
    this.#runs.push({ command, slot });
    if (this.#runs.length > KEPT_UNCLAIMED) this.#runs.shift();
    return slot;
  }

  /** `owner`'s turn ended: none of its calls is waited for. */
  drop(owner: T): void {
    for (let i = this.#calls.length - 1; i >= 0; i--)
      if (this.#calls[i]?.owner === owner) this.#calls.splice(i, 1);
  }
}
