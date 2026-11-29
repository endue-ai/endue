// What the parts of this Mac are attached to, use and measure. Each function adds its cells, the
// things outside and the relations between them to the board.
import { msg, several } from "./model.js";

const USB = "usb.controllers";

/** USB: who has files open on a drive, and the devices that are only attached. */
export function usbDevices(board, clients, usb) {
  const drives = usb.children.find((n) => n.id === "drives")?.children ?? [];
  const buses = usb.children.filter((n) => n.id !== "drives");
  if (!buses.length) return;
  board.cells.usb = [
    {
      id: USB,
      node: "usb",
      kind: "usbchip",
      label: msg("map.usbController"),
      short: msg("branch.usb"),
      sub: msg("map.controller"),
    },
  ];
  const byPid = new Map(clients.flatMap((c) => c.pids.map((pid) => [pid, c])));
  const readers = new Set();
  for (const user of drives.flatMap((drive) => drive.children)) {
    const client = byPid.get(user.fields.pid);
    if (!client) continue;
    const how = user.fields.access.message;
    client.files += user.fields.openFiles;
    readers.add(client);
    board.uses.add("files", client.item.id, USB, "files", {
      read: Number(how !== "access.write"),
      write: Number(how !== "access.read"),
    });
  }
  if (drives.length) {
    const one = drives.length === 1;
    board.outside.push({
      id: "drives",
      node: one ? drives[0].id : "drives",
      kind: "drive",
      branch: "usb",
      label: one ? drives[0].label : msg("map.drives"),
      sub: one ? drives[0].fields.size : msg("map.volumes", { count: drives.length }),
    });
    if (readers.size) {
      board.uses.add("files", USB, "drives", "usb");
      const names = [...readers].sort((a, b) => b.files - a.files).map((c) => c.item.label);
      const target = one ? drives[0].label : msg("map.drives");
      const steps = [several(names), msg("map.usbController"), target];
      board.paths.push({ id: "files", leaves: true, steps });
    } else board.links.push({ from: USB, to: "drives" });
  }
  const ends = (n) => (n.children.length ? n.children.flatMap(ends) : [n]);
  const known = new Set(drives.map((drive) => drive.fields.device));
  attach(
    board,
    "usbDevices",
    "usb",
    USB,
    buses
      .flatMap((bus) => bus.children)
      .flatMap(ends)
      .filter((n) => !/\bhub\b/i.test(String(n.label)) && !known.has(n.label)),
  );
}

/** Devices that are connected with no use to show: one thing, outside the Mac. */
function attach(board, id, branch, from, devices) {
  if (!devices.length) return;
  const [first] = devices;
  const one = devices.length === 1;
  const word = `${first.label} ${first.fields.kind ?? ""}`;
  const kind = /keyboard/i.test(word)
    ? "keyboard"
    : /mouse|trackpad/i.test(word)
      ? "mouse"
      : "device";
  board.outside.push({
    id,
    node: one ? first.id : branch,
    kind: one ? kind : "device",
    branch,
    label: one ? first.label : msg(`map.${id}`),
    sub: one ? msg("map.connected") : msg("map.devices", { count: devices.length }),
  });
  board.links.push({ from, to: id });
}

/** Bluetooth: the device sound goes to, and the others that are connected. */
export function radios(board, bluetooth) {
  board.cells.bluetooth = bluetooth.children.map((controller) => ({
    id: controller.id,
    node: controller.id,
    kind: "btchip",
    label: msg("map.bluetoothController"),
    short: msg("branch.bluetooth"),
    sub: msg("map.controller"),
  }));
  for (const controller of bluetooth.children) {
    const on = controller.children.filter((d) => d.fields.status?.message === "radio.connected");
    const output = on.find((device) => device.fields.audio);
    if (output) {
      board.outside.push({
        id: "audio",
        node: output.id,
        kind: "headphones",
        branch: "bluetooth",
        label: output.label,
        sub: msg("map.audio"),
      });
      board.uses.add("audio", controller.id, "audio", "audio");
      const steps = [msg("map.bluetoothController"), output.label];
      board.paths.push({ id: "audio", leaves: true, steps });
    }
    const others = on.filter((device) => device !== output);
    attach(board, "radios", "bluetooth", controller.id, others);
    if (on.length) break;
  }
}

function sensorSub({ id, children }) {
  const fields = children.map((n) => n.fields);
  const has = (key) => fields.find((f) => f[key])?.[key];
  if (id === "power") return has("charge") ?? has("powerSource");
  if (id === "batterySensors") return has("voltage");
  if (id === "thermal") {
    const limit = children.find((n) => n.id === "CPU_Speed_Limit")?.fields.reading;
    if (limit) return limit;
    const quiet = fields.every((f) => /\bno .*recorded/i.test(String(f.reading)));
    return msg(quiet ? "map.noWarning" : "map.warning");
  }
  return children.length > 1 ? msg("map.readings", { count: children.length }) : undefined;
}

/** Hardware and sensors: what is measured, and by what. A reading never leaves this Mac. */
export function measures(board, hardware, sensors) {
  const part = (id) => hardware.children.find((n) => n.id === id);
  const cores = /^proc (\d+):/.exec(String(part("part.cpu")?.fields.cores))?.[1];
  const subs = {
    "part.cpu": cores && msg("map.cores", { count: cores }),
    "part.memory": part("part.memory")?.fields.memory,
    "part.disk": part("part.disk")?.fields.size,
  };
  board.cells.hardware = ["part.cpu", "part.memory", "part.disk"].filter(part).map((id) => ({
    id,
    node: id,
    kind: id.slice("part.".length),
    label: part(id).label,
    sub: subs[id],
  }));

  const groups = sensors.children.filter((n) => n.children.length);
  const physical = groups.find((n) => n.id === "physicalSensors");
  const onChip = physical?.children.some(
    ({ label, fields }) =>
      /temp/i.test(String(fields.kind)) &&
      /cpu|core|soc|proc/i.test(`${label} ${fields.location ?? ""}`),
  );
  const source = onChip ? physical : groups.find((n) => n.id === "thermal");
  if (source && part("part.cpu")) {
    board.uses.add("measure", source.id, "part.cpu", onChip ? "temperature" : "thermal");
    const steps = [source.label, part("part.cpu").label];
    board.paths.push({ id: "measure", leaves: false, steps });
  }
  board.cells.sensors = groups
    .sort((a, b) => Number(b === source) - Number(a === source))
    .map((n) => ({
      id: n.id,
      node: n.id,
      kind: n.id,
      label: n.label,
      short: msg(`sensor.${n.id}`),
      sub: sensorSub(n),
    }));
}
