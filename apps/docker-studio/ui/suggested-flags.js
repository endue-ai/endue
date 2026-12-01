// What a command AI suggested may say, read the way docker reads it: per subcommand, the flags the
// studio knows (none it does not), which of them take a value, and the values that name something
// on this computer, a folder, a volume or a mount, held to the person's own folders. Anything else
// is still the person's to run: the card copies the command. Pure.

/**
 * A flag's kind: `true` takes no value, "value" one value, "path" a folder or file on this computer,
 * "volume" a `-v` volume, "mount" a `--mount`, "network" a network that is not the host's.
 * @typedef {true | "value" | "path" | "volume" | "mount" | "network"} Kind
 * @typedef {Record<string, Kind>} Flags
 */

/** Every subcommand's. */
const ANY = /** @type {Flags} */ ({
  "--format": "value",
  "--filter": "value",
  "-q": true,
  "--quiet": true,
  "-a": true,
  "--all": true,
  "--no-trunc": true,
  "--help": true,
});

const LOGS = /** @type {Flags} */ ({
  "-f": true,
  "--follow": true,
  "--tail": "value",
  "-n": "value",
  "--since": "value",
  "--until": "value",
  "-t": true,
  "--timestamps": true,
  "--details": true,
});
const STOP = /** @type {Flags} */ ({
  "-t": "value",
  "--time": "value",
  "-s": "value",
  "--signal": "value",
});
const PRUNE = /** @type {Flags} */ ({ "-f": true, "--force": true, "--volumes": true });
const RUN = /** @type {Flags} */ ({
  "-d": true,
  "--detach": true,
  "--rm": true,
  "-i": true,
  "-t": true,
  "-it": true,
  "-ti": true,
  "--interactive": true,
  "--tty": true,
  "--init": true,
  "--read-only": true,
  "-P": true,
  "--publish-all": true,
  "--name": "value",
  "-p": "value",
  "--publish": "value",
  "--expose": "value",
  "-e": "value",
  "--env": "value",
  "-l": "value",
  "--label": "value",
  "--restart": "value",
  "-w": "value",
  "--workdir": "value",
  "--platform": "value",
  "--pull": "value",
  "-m": "value",
  "--memory": "value",
  "--cpus": "value",
  "--shm-size": "value",
  "--hostname": "value",
  "--entrypoint": "value",
  "-u": "value",
  "--user": "value",
  "--gpus": "value",
  "--add-host": "value",
  "--tmpfs": "value",
  "--health-cmd": "value",
  "--network": "network",
  "--net": "network",
  "-v": "volume",
  "--volume": "volume",
  "--mount": "mount",
});
const EXEC = /** @type {Flags} */ ({
  "-d": true,
  "--detach": true,
  "-i": true,
  "-t": true,
  "-it": true,
  "-e": "value",
  "--env": "value",
  "-w": "value",
  "--workdir": "value",
  "-u": "value",
  "--user": "value",
});
const BUILD = /** @type {Flags} */ ({
  "-t": "value",
  "--tag": "value",
  "-f": "path",
  "--file": "path",
  "--build-arg": "value",
  "--target": "value",
  "--platform": "value",
  "--label": "value",
  "--progress": "value",
  "--no-cache": true,
  "--pull": true,
});

/** The flags of each subcommand, a group's as `group verb`. */
export const FLAGS = /** @type {Record<string, Flags>} */ ({
  ps: { "-s": true, "--size": true, "-n": "value", "--last": "value", "-l": true },
  logs: LOGS,
  inspect: { "--type": "value", "-s": true, "--size": true },
  top: {},
  stats: { "--no-stream": true },
  images: { "--digests": true },
  version: {},
  info: {},
  port: {},
  diff: {},
  history: { "-H": true, "--human": true },
  search: { "--limit": "value" },
  start: { "-i": true },
  stop: STOP,
  restart: STOP,
  pause: {},
  unpause: {},
  kill: { "-s": "value", "--signal": "value" },
  rm: { "-f": true, "--force": true, "-v": true, "--volumes": true },
  rmi: { "-f": true, "--force": true, "--no-prune": true },
  pull: { "--platform": "value", "--all-tags": true },
  tag: {},
  rename: {},
  update: { "--restart": "value", "-m": "value", "--memory": "value", "--cpus": "value" },
  run: RUN,
  create: RUN,
  exec: EXEC,
  cp: { "--archive": true },
  build: BUILD,
  "container ls": { "-s": true, "--size": true, "-n": "value", "--last": "value", "-l": true },
  "container prune": PRUNE,
  "image ls": { "--digests": true },
  "image prune": PRUNE,
  "image push": { "--all-tags": true },
  "volume ls": {},
  "volume create": { "--label": "value" },
  "volume rm": { "-f": true, "--force": true },
  "volume prune": PRUNE,
  "network ls": {},
  "network create": { "--driver": "value", "-d": "value", "--subnet": "value", "--label": "value" },
  "network rm": { "-f": true, "--force": true },
  "network prune": PRUNE,
  "network connect": { "--alias": "value" },
  "network disconnect": { "-f": true, "--force": true },
  "system df": { "-v": true, "--verbose": true },
  "system prune": PRUNE,
  "builder prune": PRUNE,
  compose: {
    "-p": "value",
    "--project-name": "value",
    "-f": "path",
    "--file": "path",
    "--project-directory": "path",
    "--profile": "value",
  },
  "compose ps": {},
  "compose logs": LOGS,
  "compose config": { "--services": true, "--volumes": true },
  "compose up": {
    "-d": true,
    "--detach": true,
    "--build": true,
    "--no-build": true,
    "--remove-orphans": true,
    "--force-recreate": true,
    "--no-deps": true,
    "--wait": true,
  },
  "compose down": { "-v": true, "--volumes": true, "--remove-orphans": true, "-t": "value" },
  "compose start": {},
  "compose stop": STOP,
  "compose restart": STOP,
  "compose pull": {},
  "compose build": { "--no-cache": true, "--pull": true },
  "compose ls": {},
});

/** The subcommands whose flags end at the first word: after it comes the container's command. */
const UNTIL_WORD = new Set(["run", "create", "exec"]);

/** A folder or file of the person's on this computer: their home, a temporary folder or a drive,
 * written in full, with no hidden part, no step up and nothing under ~/Library. */
export function ownPath(/** @type {string} */ path) {
  const home = /^(~|\/Users\/[^/]+|\/home\/[^/]+)(\/|$)/.exec(path);
  const under = home ? path.slice(home[0].length) : "";
  const parts = path.split("/").slice(1);
  if (parts.some((p) => p === ".." || p === "." || p.startsWith("."))) return false;
  if (home) return !/^Library(\/|$)/.test(under);
  return /^\/(private\/)?tmp(\/|$)|^\/Volumes\/[^/]+\//.test(path);
}

/** A `-v` volume: a named or anonymous one, or one of the person's folders. */
function ownVolume(/** @type {string} */ spec) {
  const [source = "", ...rest] = spec.split(":");
  if (rest.length === 0) return source.startsWith("/");
  if (/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(source)) return true;
  return ownPath(source);
}

/** A `--mount`: a volume, a tmpfs, or a bind of one of the person's folders. */
function ownMount(/** @type {string} */ spec) {
  const fields = new Map(
    spec.split(",").map((f) => {
      const at = f.indexOf("=");
      return /** @type {[string, string]} */ (at < 0 ? [f, ""] : [f.slice(0, at), f.slice(at + 1)]);
    }),
  );
  const type = fields.get("type") ?? "volume";
  if (type === "volume" || type === "tmpfs") return true;
  return type === "bind" && ownPath(fields.get("source") ?? fields.get("src") ?? "");
}

/** Whether `value` is one a flag of `kind` may take. */
function fits(/** @type {Kind} */ kind, /** @type {string} */ value) {
  if (kind === "path") return ownPath(value);
  if (kind === "volume") return ownVolume(value);
  if (kind === "mount") return ownMount(value);
  if (kind === "network") return value !== "host" && value !== "";
  return true;
}

/** The flags of a group's verb: its own, or the plain subcommand's (`container stop` as `stop`). */
const flagsOf = (/** @type {string} */ verb) => {
  const [group, sub = ""] = verb.split(" ");
  if (FLAGS[verb]) return FLAGS[verb];
  if (group === "image" && sub === "rm") return FLAGS.rmi;
  return sub ? FLAGS[sub] : undefined;
};

/**
 * Read a suggestion's arguments (after `docker`) the way docker reads them: why they are not ones
 * the studio runs, or "" when they are. A group's flags (compose's `-p`, `-f`) come before its verb;
 * a word that is a folder (a build's context, a copy's side on this computer) is held to the
 * person's folders; after `run`, `create` and `exec` take their first word, the rest is the
 * container's command and stays as it is.
 * @param {string[]} list @param {boolean} group Whether `list[0]` is a group (container, compose...).
 * @returns {{ verb: string, why: string }}
 */
export function readFlags(list, group) {
  const [first = "", ...rest] = list;
  let verb = first;
  /** @type {Flags | undefined} */
  let flags = group ? (FLAGS[first] ?? {}) : FLAGS[first];
  for (let i = 0; i < rest.length; i++) {
    const arg = /** @type {string} */ (rest[i]);
    if (arg === "--" || arg === "-" || !arg.startsWith("-")) {
      if (verb === first && group) {
        verb = `${first} ${arg}`;
        flags = flagsOf(verb);
        if (!flags)
          return { verb, why: `docker ${verb} is not one the studio runs from a suggestion.` };
        continue;
      }
      if (UNTIL_WORD.has(verb)) return { verb, why: "" };
      if (verb === "build" && !/^https?:\/\//.test(arg) && !ownPath(arg))
        return { verb, why: `${arg} is not a folder of yours written in full.` };
      if (verb === "cp" && !arg.includes(":") && arg !== "-" && !ownPath(arg))
        return { verb, why: `${arg} is not a folder of yours written in full.` };
      continue;
    }
    const at = arg.indexOf("=");
    const name = at > 0 && arg.startsWith("--") ? arg.slice(0, at) : arg;
    const kind = { ...ANY, ...(flags ?? {}) }[name];
    if (kind === undefined)
      return { verb, why: `${name} is not a flag the studio runs from a suggestion.` };
    if (kind === true) {
      if (at > 0) return { verb, why: `${name} takes no value.` };
      continue;
    }
    const value = at > 0 ? arg.slice(at + 1) : rest[++i];
    if (value === undefined) return { verb, why: `${name} needs a value.` };
    if (!fits(kind, value))
      return { verb, why: `${name} ${value} reaches outside your own folders.` };
  }
  if (group && verb === first) return { verb, why: `docker ${first} needs what to do.` };
  return { verb, why: flags ? "" : `docker ${verb} is not one the studio runs from a suggestion.` };
}
