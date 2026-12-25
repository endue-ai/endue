// The rules at work: every look feeds each owner's usual set and is judged against the set as it was
// before it. What a rule on finds becomes a notice, one per owner and rule an hour, several
// destinations in one. Settings hold the rules; while they are on, a page out of sight still looks.
import { daysOf, setOf } from "./baseline.js";
import { placeOf } from "./journal-lines.js";
import { anyOn, isListed, QUIET_MS, rangesOf, rulesOf, sentBy, uploadSpan } from "./rules.js";

/** How many judgements and last notices are kept. */
const KEEP = 5_000;

/**
 * @param {{
 *   ctx: any,
 *   app: Pick<ReturnType<typeof import("./app.js").createTraffic>, "state" | "lines" | "on" | "replan">,
 *   places: Pick<ReturnType<typeof import("./places.js").createPlaces>, "known">,
 *   baseline: import("./baseline.js").Baseline,
 *   marked: import("./usual.js").Marked,
 *   notices: ReturnType<typeof import("./notices.js").createNotices>,
 *   read?: Promise<unknown>,
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 * }} deps `read` settles once the place files kept are read: no look is judged before
 */
export function createWatch({ ctx, app, places, baseline, marked, notices, read: filed, clock }) {
  const settings = { notices: false, rules: /** @type {any} */ ({}), days: 14, addresses: false };
  let rules = rulesOf({}, false);
  let ranges = rangesOf([]);
  /** How the rules judged each destination, by its place. @type {Map<string, "usual" | "new">} */
  let judged = new Map();
  /** When each owner's rule last told, by `<set> <rule>`. @type {Map<string, number>} */
  let told = new Map();
  /** Destinations over the upload threshold, which tell again only once they were under it. */
  const over = new Set();
  let last = Number.NEGATIVE_INFINITY;
  /** What is not written yet, and when it last was. */
  let [dirty, saved] = [false, Number.NEGATIVE_INFINITY];
  /** @type {Set<() => void>} */
  const heard = new Set();

  const feeds = () => ({ runs: app.state.runs, tabs: app.state.tabs });
  /** Write what was judged and told: at once after a notice, else at most once a minute. */
  function save(now = false) {
    if (!dirty || (!now && clock.now() - saved < 60_000)) return;
    [dirty, saved] = [false, clock.now()];
    const value = { v: 1, judged: [...judged].slice(-KEEP), told: [...told].slice(-KEEP) };
    void ctx.bridge.call("store.set", { key: "judged", value }).catch(() => {});
  }
  const networkOf = (/** @type {import("./places.js").Answer | undefined} */ where) =>
    where && typeof where === "object" && where.network?.number
      ? `AS${where.network.number}`
      : undefined;

  async function read() {
    const { value } = await ctx.bridge.call("store.get", { key: "judged" }).catch(() => ({}));
    if (value?.v !== 1) return;
    if (Array.isArray(value.judged)) judged = new Map([...value.judged, ...judged]);
    if (Array.isArray(value.told)) told = new Map([...value.told, ...told]);
  }
  const ready = Promise.all([read(), baseline.load(), marked.load(), filed]);
  let loaded = false;

  function apply() {
    rules = rulesOf(settings.rules, settings.notices);
    ranges = rangesOf(rules.listed.addresses);
    app.replan();
    for (const hear of heard) hear();
  }
  const KEYS = /** @type {const} */ ({
    notices: (/** @type {unknown} */ v) => ({ notices: v === true }),
    rules: (/** @type {unknown} */ v) => ({ rules: v ?? {} }),
    baseline: (/** @type {unknown} */ v) => ({ days: daysOf(v) }),
    "notice-addresses": (/** @type {unknown} */ v) => ({ addresses: v === true }),
  });
  for (const [key, set] of Object.entries(KEYS))
    void Promise.resolve(ctx.settings.get(key)).then(
      (value) => {
        Object.assign(settings, set(value));
        apply();
      },
      () => {},
    );
  ctx.settings.onChange((/** @type {any} */ { key, value }) => {
    const set = KEYS[/** @type {keyof typeof KEYS} */ (key)];
    if (!set) return;
    Object.assign(settings, set(value));
    apply();
  });

  /** Judge one look, then feed it. @param {import("./model.js").Look} look */
  function judge(look) {
    /** @type {Map<string, import("./notices.js").Hit>} */
    const hits = new Map();
    const hit = (/** @type {import("./notices.js").Hit} */ found) => {
      const key = `${found.set} ${found.rule}`;
      const had = hits.get(key);
      const [one] = found.destinations;
      if (!had) hits.set(key, found);
      else if (one && !had.destinations.some(({ address }) => address === one.address))
        had.destinations.push(one);
    };
    /** @type {Map<string, { networks: string[], countries: string[] }>} */
    const reached = new Map();
    const { runs, tabs } = feeds();
    for (const one of look.connections) {
      if (one.zone !== "outside") continue;
      const set = setOf(one.owner, { runs, tabs });
      const where = places.known(one.remote);
      // Its place is being looked up: the next look judges it.
      if (where === undefined) continue;
      const destination = { address: one.remote, where };
      const base = { set, owner: one.owner, process: one.process, destinations: [destination] };
      if (rules.listed.on && isListed(one.remote, ranges)) hit({ ...base, rule: "listed" });
      const place = where && typeof where === "object" ? where : undefined;
      const network = networkOf(where);
      const country = place?.country;
      if (!network && !country) continue;
      const id = placeOf(one.owner, one.remote);
      if (marked.covers(set, [network, one.remote])) {
        if (judged.get(id) !== "usual") [dirty] = [true, judged.set(id, "usual")];
        continue;
      }
      const newNetwork = !!network && !baseline.usual(set, "networks", network);
      const newCountry = !!country && !baseline.usual(set, "countries", country);
      const isNew = !baseline.learning(set) && (newNetwork || newCountry);
      if (!judged.has(id)) [dirty] = [true, judged.set(id, isNew ? "new" : "usual")];
      const into = reached.get(set) ?? { networks: [], countries: [] };
      if (network) into.networks.push(network);
      if (country) into.countries.push(country);
      reached.set(set, into);
      if (!isNew) continue;
      const run = one.owner.kind === "run" ? runs.get(one.owner.runId ?? "") : undefined;
      if (run?.access === "agent" && run.state === "running" && rules.runReachingOut.on)
        hit({ ...base, rule: "runReachingOut", run });
      else {
        // Without a network file, a new country is the new network.
        const byCountry = !network && newCountry && !rules.newCountry.on;
        if ((newNetwork || byCountry) && rules.newNetwork.on) hit({ ...base, rule: "newNetwork" });
        if (newCountry && rules.newCountry.on) hit({ ...base, rule: "newCountry" });
      }
    }
    if (rules.largeUpload.on) uploads(look, hit);
    for (const [set, values] of reached) baseline.feed(set, values);
    return [...hits.values()];
  }

  /** Bytes sent to one destination over the journal's last minutes. */
  function uploads(
    /** @type {import("./model.js").Look} */ look,
    /** @type {(found: import("./notices.js").Hit) => void} */ hit,
  ) {
    const span = uploadSpan(rules, look.at);
    const lines = app.lines(span.from, span.to);
    const sums = sentBy(lines, (line) => placeOf(line.owner, line.address));
    for (const [id, bytes] of sums) {
      if (bytes <= span.bytes) {
        over.delete(id);
        continue;
      }
      if (over.has(id)) continue;
      over.add(id);
      const line = lines.find((one) => placeOf(one.owner, one.address) === id);
      if (!line) continue;
      const process = look.connections.find(
        (one) => one.remote === line.address && placeOf(one.owner, one.remote) === id,
      )?.process;
      hit({
        ...{ rule: "largeUpload", set: setOf(line.owner, feeds()), owner: line.owner, bytes },
        process: process ?? null,
        destinations: [{ address: line.address, where: places.known(line.address) }],
      });
    }
  }

  let clears = app.state.clears;
  /** A look came: judge it, once what was kept is read. */
  function onLook() {
    if (app.state.clears !== clears) {
      clears = app.state.clears;
      forget();
    }
    const look = app.state.look;
    if (!look || look.at === last || !loaded) return;
    last = look.at;
    const hits = judge(look);
    const now = clock.now();
    let tells = false;
    for (const found of hits) {
      const key = `${found.set} ${found.rule}`;
      if (now - (told.get(key) ?? Number.NEGATIVE_INFINITY) < QUIET_MS) continue;
      told.delete(key);
      told.set(key, now);
      [dirty, tells] = [true, true];
      void notices.tell(found);
    }
    if (judged.size > KEEP) judged = new Map([...judged].slice(-KEEP));
    save(tells);
    void baseline.save();
  }
  app.on(onLook);
  void ready.then(() => {
    loaded = true;
    onLook();
  });

  /** The journal was cleared: what was judged, told and learnt goes with it. */
  function forget() {
    [judged, told, dirty] = [new Map(), new Map(), true];
    over.clear();
    baseline.clear();
    save(true);
    void baseline.save(true);
  }

  return {
    ready,
    /** Whether a rule is on, so the page looks out of sight too. */
    watching: () => anyOn(rules),
    notices: () => settings.notices,
    rules: () => rules,
    days: () => settings.days,
    addresses: () => settings.addresses,
    /** Whether an owner's usual set is still learning. @param {import("@endue-ai/owners/types.js").Owner} owner */
    learning: (owner) => baseline.learning(setOf(owner, feeds())),
    setOf: (/** @type {import("@endue-ai/owners/types.js").Owner} */ owner) =>
      setOf(owner, feeds()),
    /** How the rules judged a destination. @param {import("./journal-lines.js").Destination} one */
    judged(one) {
      const set = setOf(one.owner, feeds());
      const covered = marked.covers(set, [networkOf(places.known(one.address)), one.address]);
      const verdict = covered ? "usual" : judged.get(one.id);
      return { ...(verdict ? { verdict } : {}), learning: baseline.learning(set) };
    },
    /** Hear when the settings change. @param {() => void} hear */
    on: (hear) => heard.add(hear),

    /** Write what is not written yet: the page may go. */
    flush() {
      save(true);
      return baseline.save(true);
    },
  };
}

/** @typedef {ReturnType<typeof createWatch>} Watch */
