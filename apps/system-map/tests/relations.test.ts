import { expect, it } from "vitest";
import { flows, hostOf } from "../ui/flows.js";
import { snapshot } from "../ui/topology.js";
import { fileUsers, usbVolumes } from "../ui/volumes.js";
import { desktop, notebook } from "./reports.js";

type Label = string | { message: string; params?: Record<string, unknown> };
const say = (label: Label): string => (typeof label === "string" ? label : label.message);

/** A map with each end of a line by its name. */
function read(reports: Record<string, unknown>) {
  const { map } = snapshot(reports);
  const cells = map.branches.flatMap((branch) => branch.cells);
  const names = new Map([...cells, ...map.outside].map((it) => [it.id, say(it.label)]));
  const ends = ({ from, to }: { from: string; to: string }) =>
    `${names.get(from)} > ${names.get(to)}`;
  return {
    map,
    cells: (id: string) => map.branches.find((b) => b.id === id)?.cells ?? [],
    uses: map.uses.map((use) => `${use.path}: ${ends(use)}: ${say(use.label)}`),
    links: map.links.map(ends),
    paths: map.paths.map(({ id, leaves, steps }) => [id, leaves, steps.map(say).join(" > ")]),
  };
}

it("follows web, file, audio and measuring paths from their first cell to their last", () => {
  const { map, uses, links, paths } = read(notebook);
  expect(uses).toEqual([
    "internet: Safari > Wi-Fi: use.https",
    "internet: Wi-Fi > map.router: use.wifi",
    "internet: map.router > map.servers: use.internet",
    "files: Finder > map.usbController: use.read",
    "files: map.usbController > Field notes: use.usb",
    "audio: map.bluetoothController > Headphones: use.audio",
    "measure: group.physicalSensors > part.cpu: use.temperature",
  ]);
  expect(links).toEqual([]);
  expect(paths).toEqual([
    ["internet", true, "Safari > Wi-Fi > map.router > map.servers"],
    ["files", true, "Finder > map.usbController > Field notes"],
    ["audio", true, "map.bluetoothController > Headphones"],
    ["measure", false, "group.physicalSensors > part.cpu"],
  ]);
  expect(map.outside.map((thing) => thing.id)).toEqual(["router", "servers", "drives", "audio"]);
});

it("shows Safari and Finder once, on the side their uses lead to", () => {
  const { cells } = read(notebook);
  const found = (kind: string) => cells("apps").filter((cell) => cell.kind === kind);
  expect(found("safari")).toMatchObject([{ label: "Safari", side: "network" }]);
  expect(found("finder")).toMatchObject([{ label: "Finder", side: "usb" }]);
  expect(found("terminal")).toMatchObject([{ label: "Terminal", side: undefined }]);
});

it("links a device that is only attached, and draws no use without a report of one", () => {
  const { uses, links, paths } = read(desktop);
  expect(links).toEqual([
    "Wi-Fi > map.router",
    "map.usbController > Field notes",
    "map.usbController > map.usbDevices",
    "map.bluetoothController > Desk Mouse",
  ]);
  expect(uses.filter((use) => /^(files|audio):/.test(use))).toEqual([]);
  expect(paths.map(([id]) => id)).toEqual(["internet", "nearby", "measure"]);
});

it("sends a tunnel's traffic to its servers, and the local network's past the router", () => {
  const { uses } = read(desktop);
  expect(uses).toContain("internet: utun4 > map.servers: use.tunnel");
  expect(uses).toContain("nearby: Ethernet > map.nearby: use.nearby");
  expect(uses).toContain("internet: Ethernet > map.router: use.wired");
  expect(uses).not.toContain("internet: Wi-Fi > map.router: use.wifi");
});

it("joins what there is no room for in one cell, with its uses", () => {
  const { cells, uses } = read(desktop);
  expect(cells("apps")).toHaveLength(5);
  expect(cells("apps").at(-1)).toMatchObject({ kind: "more", label: { params: { count: 5 } } });
  expect(uses).toContain("internet: ssh > utun4: use.network");
  expect(uses.filter((use) => use.startsWith("internet: map.more > Ethernet"))).toHaveLength(1);
  expect(uses.join()).not.toContain("undefined");
});

it("has the program each path names first on the map", () => {
  for (const reports of [notebook, desktop]) {
    const { map, cells } = read(reports);
    const shown = cells("apps").map((cell) => say(cell.label));
    for (const id of ["internet", "nearby", "files"]) {
      const step = map.paths.find((path) => path.id === id)?.steps[0];
      const first = typeof step === "object" ? (step.params?.name ?? step.message) : step;
      if (first) expect(shown, id).toContain(first);
    }
  }
});

it("keeps the branches when every report is missing, and invents nothing outside", () => {
  const { map } = read({});
  expect(map.branches).toHaveLength(6);
  expect(map.branches.flatMap((branch) => branch.cells)).toEqual([]);
  expect([map.outside, map.uses, map.links, map.paths]).toEqual([[], [], [], []]);
});

it("marks a report that is still on its way apart from one that is unavailable", () => {
  const wifi = (reading: string[]) =>
    snapshot({ ...notebook, wifi: undefined }, reading)
      .children.find((n) => n.id === "network")
      ?.children.find((n) => n.id === "wifi")?.fields.status;
  expect(wifi(["wifi"])).toEqual({ message: "status.reading" });
  expect(wifi([])).toEqual({ message: "status.unavailable" });
});

it("counts open connections to other computers only", () => {
  const adapters = [
    { id: "en0", fields: { ipv4: "192.0.2.5/24", ipv6: "fe80::1%en0/64, 2001:db8::5/64" } },
  ];
  const open = (local: string, remote: string, state = "ESTABLISHED", protocol = "TCP") =>
    flows([{ pid: "1", local, remote, state, protocol }], adapters);
  expect(open("192.0.2.5:50000", "203.0.113.10:443")).toEqual([
    { pid: "1", adapter: "en0", remote: "203.0.113.10", near: false, https: true },
  ]);
  expect(open("192.0.2.5:50000", "192.0.2.40:22")).toMatchObject([{ near: true, https: false }]);
  expect(open("[2001:db8::5]:50000", "[2001:db8:1::1]:443")).toMatchObject([{ near: false }]);
  expect(open("[2001:db8::5]:50000", "[2001:db8:0:0:1::9]:22")).toMatchObject([{ near: true }]);
  expect(open("192.0.2.5:5353", "224.0.0.251:5353", undefined, "UDP")).toMatchObject([
    { near: true },
  ]);
  expect(open("192.0.2.5:50000", "203.0.113.10:443", "CLOSE_WAIT")).toEqual([]);
  expect(open("192.0.2.5:50000", "192.0.2.5:8080")).toEqual([]);
  expect(open("127.0.0.1:50000", "127.0.0.1:8080")).toEqual([]);
  expect(open("198.51.100.9:50000", "203.0.113.10:443")).toEqual([]);
  expect(open("*:8080", "")).toEqual([]);
  expect(hostOf("[fe80::1%en0]:443")).toBe("fe80::1");
});

it("finds who reads and writes on a drive, and ignores folders and libraries", () => {
  const report = [
    "p320\ncFinder\nfcwd\nar\ntDIR\nf12\nar\ntREG",
    "p400\ncEditor\nf7\nau\ntREG\nf8\naw\ntREG",
    "p500\ncShell\nfcwd\nar\ntDIR\nftxt\ntREG",
  ].join("\n");
  expect(fileUsers(report)).toEqual([
    { pid: "320", owner: "Finder", files: 1, read: true, write: false },
    { pid: "400", owner: "Editor", files: 2, read: true, write: true },
  ]);
  expect(fileUsers("")).toEqual([]);
});

it("takes mounted USB drives only: no internal disk, disk image or other folder", () => {
  const volume = (mount_point: string, protocol: string, is_internal_disk = "no") => ({
    _name: mount_point,
    mount_point,
    physical_drive: { protocol, is_internal_disk },
  });
  const report = JSON.stringify({
    SPStorageDataType: [
      volume("/", "PCIe", "yes"),
      volume("/Volumes/Drive", "USB"),
      volume("/Volumes/Installer", "Disk Image"),
      volume("/private/elsewhere", "USB"),
    ],
  });
  expect(usbVolumes(report).map((v) => v.mount)).toEqual(["/Volumes/Drive"]);
});
