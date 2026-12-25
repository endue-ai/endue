/**
 * The policy hub: the commands, the settings and the policies in force, kept current from
 * app.list and init.get. Each policy module (keys, display, theme, ...) listens here.
 */
import type { AppInfo, BridgeClient, MissingApp } from "@endue-ai/bridge";
import { Commands } from "./commands";
import { CORE_SETTINGS } from "./core/defaults";
import { collect, emptyPolicy, type PolicySet } from "./policy";
import { Settings } from "./settings";

export class PolicyHub {
  readonly commands: Commands;
  readonly settings = new Settings();
  #policy: PolicySet = emptyPolicy();
  #apps: AppInfo[] = [];
  /** The apps app.list answered as missing, which the desk does not hold (ADR 0963). */
  #missing = new Set<string>();
  #profile = "default";
  #problem: string | undefined;
  readonly #listeners = new Set<(policy: PolicySet) => void>();

  constructor(bridge: BridgeClient) {
    this.commands = new Commands(bridge);
    this.settings.setDefaults(CORE_SETTINGS);
  }

  get policy(): PolicySet {
    return this.#policy;
  }

  get apps(): readonly AppInfo[] {
    return this.#apps;
  }

  /** The profile init.yaml asks to start in. */
  get startProfile(): string {
    return this.#profile;
  }

  /** Why init.yaml is not in force, for people, when the core could not apply it. */
  get initProblem(): string | undefined {
    return this.#problem;
  }

  /**
   * Collect the policies of the apps as listed now, and tell every module. `missing` is app.list's:
   * the apps the core keeps what the person had with while the desk does not hold them; without
   * it (titles in a new language) those named before stay, less the apps listed now.
   */
  apply(apps: readonly AppInfo[], missing?: readonly MissingApp[]): void {
    this.#apps = [...apps];
    const held = new Set(apps.map(({ id }) => id));
    const ids = missing?.map(({ id }) => id) ?? [...this.#missing];
    this.#missing = new Set(ids.filter((id) => !held.has(id)));
    this.#policy = collect(apps);
    // Apps register their own commands (the app host does it for what a manifest declares).
    this.commands.setActive(this.#policy.apps);
    const defaults = Object.fromEntries(
      Object.entries(this.#policy.settings).map(([key, { owner: _owner, ...setting }]) => [
        key,
        setting,
      ]),
    );
    this.settings.setDefaults({ ...defaults, ...CORE_SETTINGS });
    for (const listener of this.#listeners) listener(this.#policy);
  }

  /** Read init.yaml's settings and start profile. A core that cannot answer leaves the defaults. */
  async readInit(bridge: BridgeClient): Promise<void> {
    try {
      const init = await bridge.call("init.get", {});
      this.#profile = init.profile;
      this.#problem = init.problem;
      this.settings.setLayer("init", init.settings);
    } catch {
      // No init.get (an older core, or the browser stub): the defaults stay in force.
    }
  }

  /** Hear every new set of policies; the listener also runs once now. */
  onPolicy(listener: (policy: PolicySet) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#policy);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Whether the desk does not hold app `id` now and keeps what the person had with it (ADR 0963):
   * its windows, the files open in it, the note that a file turned it on and its place in a
   * profile's turned-off list wait for it, as the last app.list said.
   */
  missing(id: string): boolean {
    return this.#missing.has(id);
  }

  /** Whether the desk holds app `id` or keeps what the person had with it: not gone for good. */
  keeps(id: string): boolean {
    return this.#missing.has(id) || this.#apps.some((app) => app.id === id);
  }

  /** Whether an app is on now, as the last app.list said. */
  enabled(id: string): boolean {
    return this.#policy.apps.includes(id);
  }
}
