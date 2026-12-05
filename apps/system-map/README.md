# System map

Open **System map** from the launcher. On macOS it shows what is in this Mac, how its parts connect
and which paths leave it. Choose **Read system** the first time; with a lasting grant it reads when
it opens. The Wi-Fi report scans for networks, so the map comes first and its networks later.

**Map.** This Mac stands in the middle of a board whose edge is the edge of the Mac, with six
branches. The router, servers, drives and devices stand outside. Thin lines say what belongs where.
An arrow is a use a report shows: an open connection, a file open on a USB drive, the Bluetooth
device sound goes to, or a reading. A dashed line is a device with no use seen. Lines go around
the cells and apart from lines that lead elsewhere. Each has its name beside it, or where there is
no room, the number of its path. Choose a path to see it alone with its cells outlined, or an item
for its fields and uses. Escape goes back to the paths. Where a branch has more than it has room
for, its last cell stands for the rest. Small windows open with the list.

**List.** Every item in a hierarchy, with its fields. Applications group processes by bundle with
their sockets by PID.

**3D map.** Rotate the system overview by dragging, using the arrow keys or choosing a camera control.
Select a branch to inspect it. Switching between the list and 3D map retains that selection.

What the reports cannot show:

- Connections carry no route. Traffic beyond the local network goes through the router that macOS
  lists for its interface; nothing past that router is observed. Tunnels lead to the servers.
- File use covers USB drives and the processes the current user can see. It reads no file names.
  Drives on other buses and disk images are not on the map.
- Neighbor caches can hold stale entries. A bind scope describes local addresses; firewall, NAT and
  routing determine external reachability. Sensors vary with hardware, driver and OS permissions.

Collection uses the scoped process bridge with fixed programs, at most three at once; a drive's
mount point is the only argument that varies. Observations stay in memory until the next refresh or
close. The launcher command is `endue.system-map.open`. English and Korean follow the Desk language.

In `ui/`, `topology.js` builds the snapshot, `relations.js` the map's items and uses, `layout.js`
their places on the board, `routes.js` the ways of the lines, `frame.js` the scale and `tags.js` the
place of each line's name.

Run `pnpm exec vitest run apps/system-map` and `just test-e2e e2e/system-map.spec.ts`.
