import { snapshot } from "./topology.js";
import { usbVolumes } from "./volumes.js";

const profiler = (type) => ["/usr/sbin/system_profiler", "-json", type];
export const reports = {
  hardware: profiler("SPHardwareDataType"),
  battery: ["/usr/bin/pmset", "-g", "batt"],
  thermal: ["/usr/bin/pmset", "-g", "therm"],
  batterySensors: ["/usr/sbin/ioreg", "-r", "-c", "AppleSmartBattery", "-d", "1", "-w", "0"],
  physicalSensors: ["/usr/sbin/ioreg", "-r", "-c", "IOHWSensor", "-d", "1", "-w", "0"],
  usb: ["/usr/sbin/ioreg", "-p", "IOUSB", "-w", "0"],
  interfaces: ["/sbin/ifconfig", "-a"],
  peers: ["/usr/sbin/arp", "-an"],
  neighbors6: ["/usr/sbin/ndp", "-an"],
  services: profiler("SPNetworkDataType"),
  storage: profiler("SPStorageDataType"),
  audio: profiler("SPAudioDataType"),
  vpn: ["/usr/sbin/scutil", "--nc", "list"],
  wifi: profiler("SPAirPortDataType"),
  bluetooth: profiler("SPBluetoothDataType"),
  processes: ["/bin/ps", "-ww", "-axo", "pid=,pcpu=,rss=,comm="],
  sockets: ["/usr/sbin/lsof", "-nP", "-i", "-FpcfPnT"],
};

// Open files on one volume: the process, the descriptor and how it is open, never the file's name.
// The mount point is the one macOS reports, after "--", so it is a path whatever it holds.
export const openFiles = (mount) => ["/usr/sbin/lsof", "-nP", "-Fpcfat", "--", mount];

const MAX_BYTES = 4 * 1024 * 1024;
/** How long a report may take, in milliseconds. A Wi-Fi scan takes about 20 seconds on its own. */
const LIMIT = 30_000;
const SCAN_LIMIT = 90_000;

// Register before spawning: short jobs can emit output or exit before their spawn reply arrives.
/** @param {any} bridge @param {string[]} argv @param {AbortSignal} signal */
export async function readReport(bridge, argv, signal, limit = LIMIT) {
  const [command, ...args] = argv;
  signal.throwIfAborted();
  const scope = { permission: "proc:spawn", commands: [command] };
  let procId;
  let finish;
  let early = [];
  let buffered = 0;
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  let exceeded = false;
  let timer;
  const completed = new Promise((resolve) => {
    finish = resolve;
  });
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    if (procId) void bridge.call("proc.kill", { procId, scope, signal: "kill" }).catch(() => {});
    finish(null);
  }
  function feed(event) {
    if (stopped) return;
    const data = event.data;
    if (event.event === "proc.exit") {
      // lsof returns 1 when no files match. Do not interpret diagnostics as an empty table.
      finish(
        !exceeded &&
          (data.code === 0 ||
            (command === "/usr/sbin/lsof" && data.code === 1 && !text && !hadError))
          ? text + decoder.decode()
          : null,
      );
    } else if (data.stream === "stderr") {
      hadError = true;
    } else {
      const bytes =
        data.encoding === "base64"
          ? Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0))
          : new TextEncoder().encode(data.data);
      size += bytes.length;
      if (size > MAX_BYTES) {
        exceeded = true;
        stop();
        return;
      }
      text += decoder.decode(bytes, { stream: true });
    }
  }
  let hadError = false;
  const off = bridge.onEvent((event) => {
    if (event.event !== "proc.output" && event.event !== "proc.exit") return;
    if (procId === event.data.procId) feed(event);
    else if (!procId && !exceeded) {
      buffered += event.data.data?.length ?? 1;
      if (buffered > MAX_BYTES * 2) exceeded = true;
      else early.push(event);
    }
  });
  try {
    ({ procId } = await bridge.call("proc.spawn", { command, args, scope }));
    if (signal.aborted || exceeded) {
      stop();
      return null;
    }
    signal.addEventListener("abort", stop, { once: true });
    timer = setTimeout(stop, limit);
    for (const event of early) if (event.data.procId === procId) feed(event);
    early = [];
    return await completed;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    off();
  }
}

const readScope = () => ({
  permission: "proc:spawn",
  commands: [...new Set(Object.values(reports).map(([program]) => program))],
});

/** Whether the reports may be read without asking. Asking for a grant is the person's choice. */
export async function allowed(ctx) {
  const { grants } = await ctx.bridge.call("perm.query", { permission: readScope() });
  return grants.some((grant) => grant.duration !== "once");
}

function mounted(storage) {
  try {
    return usbVolumes(storage ?? "");
  } catch {
    return [];
  }
}

/**
 * Wi-Fi's report scans for networks, which takes many seconds. It runs beside the others, and
 * `early` gets a snapshot without it as soon as they are done.
 */
export async function collect(ctx, signal, askAgain = false, early = () => {}) {
  const scope = readScope();
  const reason = ctx.messages.t("grant");
  const grant = askAgain
    ? await ctx.bridge.call("perm.request", { permission: scope, reason, again: true })
    : await ctx.perm.request(scope, reason);
  if (!grant.granted) throw Error("denied");
  /** Why the first report that failed did not come, for when none did. */
  let why;
  const read = (argv, limit) =>
    readReport(ctx.bridge, argv, signal, limit).catch((error) => {
      why ??= error;
      return null;
    });
  const { wifi, ...rest } = reports;
  const scan = read(wifi, SCAN_LIMIT);
  const queue = Object.entries(rest);
  const values = {};
  async function worker() {
    while (queue.length && !signal.aborted) {
      const [key, argv] = queue.shift();
      values[key] = await read(argv);
    }
  }
  await Promise.all([worker(), worker()]);
  values.files = {};
  for (const { id, mount } of mounted(values.storage)) {
    signal.throwIfAborted();
    values.files[id] = await read(openFiles(mount));
  }
  signal.throwIfAborted();
  if (Object.values(values).some((value) => typeof value === "string"))
    early(snapshot(values, ["wifi"]));
  values.wifi = await scan;
  signal.throwIfAborted();
  if (!Object.values(values).some((value) => typeof value === "string"))
    throw Error("failed", { cause: why });
  return snapshot(values);
}
