import { batterySensors, hardware, power, processes, thermal } from "./host.js";
import { group, idFor, msg, node, source } from "./model.js";
import { interfaces, peers, routers, services, socketNode, sockets, vpn } from "./network.js";
import { physicalSensors, usb } from "./peripherals.js";
import { bluetooth, bluetoothOutput, wifi } from "./radios.js";
import { systemMap } from "./relations.js";
import { internalDisk, usbDrives } from "./volumes.js";

/** What a report adds to another branch. Without the report, that branch stays as it is. */
function extra(text, parse, missing) {
  try {
    return typeof text === "string" ? parse(text) : missing;
  } catch {
    return missing;
  }
}

function appsTree(reports, entries) {
  const byPid = new Map();
  for (const entry of entries) {
    if (!byPid.has(entry.pid)) byPid.set(entry.pid, []);
    byPid.get(entry.pid).push(socketNode(entry, "appSocket"));
  }
  return source("apps", reports.processes, (text) => {
    const bundles = new Map();
    const other = [];
    for (const process of processes(text)) {
      const { pid, cpu, rss, path, app, bundle, name } = process;
      const processNode = node(
        idFor("proc", pid, path),
        name,
        { pid, cpu, rss, path },
        byPid.get(pid) ?? [],
      );
      if (!bundle) {
        other.push(processNode);
        continue;
      }
      if (!bundles.has(bundle))
        bundles.set(bundle, node(idFor("app", bundle), app, { path: bundle }, []));
      bundles.get(bundle).children.push(processNode);
    }
    const children = [...bundles.values()].sort((a, b) => a.label.localeCompare(b.label));
    if (other.length) children.push(group("otherProcesses", other));
    return children;
  });
}

/** Mark the Bluetooth device that sound goes to. */
function markOutput(radios, name) {
  const devices = radios.children.flatMap((controller) => controller.children);
  const output = devices.find((device) => device.label === name);
  if (output) output.fields.audio = msg("audio.output");
}

/**
 * One in-memory snapshot. Missing reports and successful empty reports have different states, and
 * `reading` names the groups whose report is still on its way.
 * @param {Record<string, any>} reports @param {string[]} reading
 */
export function snapshot(reports, reading = []) {
  const host = source("hardware", reports.hardware, hardware);
  const [machine] = host.children;
  host.children.push(...extra(reports.storage, internalDisk, []));
  const sensorNodes = [
    source("physicalSensors", reports.physicalSensors, physicalSensors),
    source("power", reports.battery, power),
    source("thermal", reports.thermal, thermal),
    source("batterySensors", reports.batterySensors, batterySensors),
  ];
  const entries = sockets(reports.sockets ?? "");
  const socketGroup = (id, predicate) =>
    source(id, reports.sockets, () => entries.filter(predicate).map((s) => socketNode(s, id)));
  const network = group("network", [
    source("interfaces", reports.interfaces, interfaces),
    source("routers", reports.services, routers),
    source("vpn", reports.vpn, vpn),
    reading.includes("wifi")
      ? group("wifi", [], { status: msg("status.reading") })
      : source("wifi", reports.wifi, wifi),
    source("peers", reports.peers, peers),
    source("neighbors6", reports.neighbors6, peers),
    socketGroup("listeners", (s) => s.state === "LISTEN"),
    socketGroup("connections", (s) => Boolean(s.remote)),
    socketGroup("bound", (s) => !s.remote && s.protocol === "UDP"),
  ]);
  network.children.find((n) => n.id === "listeners").fields.note = msg("network.reachability");
  const apps = appsTree(reports, entries);
  if (typeof reports.sockets !== "string") apps.fields.connections = msg("status.unavailable");
  const devices = source("usb", reports.usb, usb);
  const drives = source("drives", reports.storage, (text) => usbDrives(text, reports.files));
  if (typeof reports.storage === "string") devices.children.push(drives);
  const radios = source("bluetooth", reports.bluetooth, bluetooth);
  markOutput(radios, extra(reports.audio, bluetoothOutput, undefined));
  const tree = node("computer", machine?.label ?? msg("group.computer"), machine?.fields ?? {}, [
    host,
    devices,
    group("sensors", sensorNodes),
    network,
    radios,
    apps,
  ]);
  const found = extra(reports.services, services, []);
  return { ...tree, map: systemMap(tree, { entries, services: found }) };
}
