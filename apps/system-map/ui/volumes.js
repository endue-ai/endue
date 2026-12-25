import { idFor, msg, node, profile } from "./model.js";

const size = (bytes) =>
  bytes >= 1e12 ? `${Number((bytes / 1e12).toFixed(1))} TB` : `${Math.round(bytes / 1e9)} GB`;

function volumes(text) {
  return profile(text, "SPStorageDataType")
    .filter((r) => r.mount_point)
    .map((r) => {
      const drive = r.physical_drive ?? {};
      return {
        id: r.volume_uuid ?? r.bsd_name ?? r.mount_point,
        name: r._name,
        mount: r.mount_point,
        size: r.size_in_bytes ? size(r.size_in_bytes) : undefined,
        device: drive.device_name,
        protocol: drive.protocol,
        medium: drive.medium_type,
        internal: drive.is_internal_disk === "yes",
      };
    });
}

/** The disk this Mac starts from, or its first internal one. */
export function internalDisk(text) {
  const internal = volumes(text).filter((v) => v.internal);
  const disk = internal.find((v) => v.mount === "/") ?? internal[0];
  if (!disk) return [];
  const { size, device, protocol, medium } = disk;
  return [node("part.disk", msg("part.disk"), { size, device, protocol, medium })];
}

/** Volumes on USB drives. Disk images are files, not drives, and their protocol says so. */
export function usbVolumes(text) {
  return volumes(text).filter(
    (v) => !v.internal && v.protocol === "USB" && v.mount.startsWith("/Volumes/"),
  );
}

/** The processes with files open on a volume, from lsof's records without the files' names. */
export function fileUsers(text) {
  const users = new Map();
  let user;
  let file;
  const keep = () => {
    if (file?.type !== "REG" || !/^\d+$/.test(file.fd)) return;
    user.files += 1;
    user.read ||= file.access === "r" || file.access === "u";
    user.write ||= file.access === "w" || file.access === "u";
  };
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line[0] === "p") {
      keep();
      file = undefined;
      user = { pid: value, owner: undefined, files: 0, read: false, write: false };
      users.set(value, user);
    } else if (line[0] === "c" && user) user.owner = value;
    else if (line[0] === "f" && user) {
      keep();
      file = { fd: value };
    } else if (line[0] === "a" && file) file.access = value;
    else if (line[0] === "t" && file) file.type = value;
  }
  keep();
  return [...users.values()].filter((u) => u.files);
}

const access = ({ read, write }) =>
  msg(read && write ? "access.readWrite" : write ? "access.write" : "access.read");

/** USB volumes with who uses them. `files` holds the open-file report of each volume by its ID. */
export function usbDrives(text, files = {}) {
  return usbVolumes(text).map(({ id, name, size, device, protocol, mount }) => {
    const report = files[id];
    const users = typeof report === "string" ? fileUsers(report) : [];
    const fields = { size, device, protocol, mount };
    if (typeof report !== "string") fields.openFiles = msg("status.unavailable");
    return node(
      idFor("drive", id),
      name,
      fields,
      users.map((u) =>
        node(idFor("fileUser", id, u.pid), u.owner ?? u.pid, {
          pid: u.pid,
          openFiles: u.files,
          access: access(u),
        }),
      ),
    );
  });
}
