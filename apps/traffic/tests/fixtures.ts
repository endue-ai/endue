// Three looks at a Mac and at a Linux computer, 2 and 3 seconds apart: what the connections' program
// wrote, and beside it the process table, the runs and the terminal tabs of the owners' own fixtures.
// Every address, name and number is made up.
import { linux as owningLinux, macos as owningMacos } from "../../owners/tests/fixtures";

export const START = Date.parse("2026-11-29T09:00:00Z");
/** When each of the three looks is taken. */
export const TIMES = [START, START + 2_000, START + 5_000];

/** nettop's own columns, and the end of a TCP line, a UDP line and a process's. */
export const HEAD =
  "time,,interface,state,bytes_in,bytes_out,rx_dupe,rx_ooo,re-tx,rtt_avg,rcvsize,tx_win,tc_class,tc_mgt,cc_algo,P,C,R,W,arch,";
export const TCP = "0,0,0,12.50 ms,131072,131072,BE,-,cubic,-,-,-,-,so,";
const UDP = ",,,,786896,,BE,,,,,,,so,";
const QUIC = ",,,40.94 ms,0,,BE,,,,,,,ch,";
const LISTEN = ",,,,,,,,-,cubic,-,-,-,-,so,";
export const PROC = "0,0,0,,,,,,,,,,,,";

const macosLooks = [
  `${HEAD}
09:00:00.000101,trustd.402,,,120,60,${PROC}
09:00:00.000102,udp4 *:5353<->*:*,en0,,120,60,${UDP}
09:00:00.000103,node.602,,,1000,500,${PROC}
09:00:00.000104,tcp4 10.0.0.20:50001<->192.0.2.10:443,en0,Established,1000,500,${TCP}
09:00:00.000105,claude.712,,,5000,2000,${PROC}
09:00:00.000106,tcp4 10.0.0.20:50002<->198.51.100.7:443,en0,Established,5000,2000,${TCP}
09:00:00.000107,python3.12.621,,,340,140,${PROC}
09:00:00.000108,tcp6 2001:db8:0:1::20.50003<->2001:db8::53.443,en0,Established,300,100,${TCP}
09:00:00.000109,tcp4 127.0.0.1:8000<->127.0.0.1:50010,lo0,Established,40,40,${TCP}
09:00:00.000110,tcp4 *:8000<->*:*,,Listen,,${LISTEN}
09:00:00.000111,tcp6 *.8000<->*.*,,Listen,,${LISTEN}
09:00:00.000112,Engine Helper.730,,,12120,9860,${PROC}
09:00:00.000113,tcp4 10.0.0.20:50004<->203.0.113.9:8443,en0,Established,10000,9000,${TCP}
09:00:00.000114,quic4 10.0.0.20:50005<->203.0.113.9:443,en0,,2000,800,${QUIC}
09:00:00.000115,udp4 10.0.0.20:50011<->10.0.0.1:53,en0,,120,60,${UDP}
09:00:00.000116,tcp6 fe80::1%en0.50012<->fe80::2%en0.7000,en0,Established,10,10,${TCP}
`,
  `${HEAD}
09:00:02.000101,node.602,,,3000,900,${PROC}
09:00:02.000102,tcp4 10.0.0.20:50001<->192.0.2.10:443,en0,Established,3000,900,${TCP}
09:00:02.000103,make.604,,,700,90,${PROC}
09:00:02.000104,tcp4 10.0.0.20:50006<->198.51.100.80:80,en0,TimeWait,700,90,${TCP}
09:00:02.000105,claude.712,,,5000,2000,${PROC}
09:00:02.000106,tcp4 10.0.0.20:50002<->198.51.100.7:443,en0,Established,5000,2000,${TCP}
09:00:02.000107,python3.12.621,,,640,290,${PROC}
09:00:02.000108,tcp6 2001:db8:0:1::20.50003<->2001:db8::53.443,en0,Established,600,250,${TCP}
09:00:02.000109,tcp4 127.0.0.1:8000<->127.0.0.1:50010,lo0,Established,40,40,${TCP}
09:00:02.000110,Engine Helper.730,,,3020,1060,${PROC}
09:00:02.000111,tcp4 10.0.0.20:50004<->203.0.113.9:8443,en0,Established,400,100,${TCP}
09:00:02.000112,quic4 10.0.0.20:50005<->203.0.113.9:443,en0,,2500,900,${QUIC}
09:00:02.000113,udp4 10.0.0.20:50011<->10.0.0.1:53,en0,,120,60,${UDP}
09:00:02.000114,tcp6 fe80::1%en0.50012<->fe80::2%en0.7000,en0,Established,10,10,${TCP}
`,
  `${HEAD}
09:00:05.000101,node.602,,,9000,1500,${PROC}
09:00:05.000102,tcp4 10.0.0.20:50001<->192.0.2.10:443,en0,Established,9000,1500,${TCP}
09:00:05.000103,claude.712,,,100,50,${PROC}
09:00:05.000104,tcp4 10.0.0.20:50007<->198.51.100.7:8443,en0,SynSent,100,50,${TCP}
09:00:05.000105,python3.12.621,,,640,290,${PROC}
09:00:05.000106,tcp6 2001:db8:0:1::20.50003<->2001:db8::53.443,en0,Established,600,250,${TCP}
09:00:05.000107,tcp4 127.0.0.1:8000<->127.0.0.1:50010,lo0,Established,40,40,${TCP}
09:00:05.000108,Engine Helper.730,,,3520,1260,${PROC}
09:00:05.000109,tcp4 10.0.0.20:50004<->203.0.113.9:8443,en0,Established,900,300,${TCP}
09:00:05.000110,quic4 10.0.0.20:50005<->203.0.113.9:443,en0,,2500,900,${QUIC}
09:00:05.000111,udp4 10.0.0.20:50011<->10.0.0.1:53,en0,,120,60,${UDP}
09:00:05.000112,tcp6 fe80::1%en0.50012<->fe80::2%en0.7000,en0,Established,10,10,${TCP}
`,
];

/** One socket of ss's: its line, and under a TCP one its counters, which leave out what is nothing. */
function socket(
  state: string,
  local: string,
  remote: string,
  held: [process: string, pid: number],
  bytes?: [received: number, sent: number],
) {
  const line = `${bytes ? "tcp" : "udp"}   ${state} 0      0      ${local.padStart(24)} ${remote.padStart(24)} users:(("${held[0]}",pid=${held[1]},fd=21)) uid:1000 ino:41001 sk:1001 cgroup:/user.slice <->`;
  if (!bytes) return line;
  const count = (name: string, value: number) => (value === 0 ? "" : ` ${name}:${value}`);
  return `${line}\n\t cubic wscale:8,7 rto:212 rtt:11.5/0.8 mss:1448 cwnd:10${count("bytes_sent", bytes[1])}${count("bytes_acked", bytes[1])}${count("bytes_received", bytes[0])} segs_out:12 segs_in:11 send 10Mbps minrtt:11.2`;
}

const node: [string, number] = ["node", 1202];
const make: [string, number] = ["make", 1204];
const codex: [string, number] = ["codex", 1102];
const python: [string, number] = ["python3", 1301];
const notes: [string, number] = ["notes-board", 1450];
/** What every look finds: the loopback, the network, a socket another user holds. */
const steady = [
  socket("ESTAB", "127.0.0.1:8000", "127.0.0.1:50010", python, [40, 40]),
  socket("ESTAB", "10.0.0.20%eth0:50011", "10.0.0.1:53", notes),
  socket("ESTAB", "[::ffff:10.0.0.20]:50012", "[::ffff:10.0.0.2]:7000", notes, [10, 0]),
  socket("ESTAB", "10.0.0.20:50005", "203.0.113.9:443", notes),
];
const other =
  "tcp   ESTAB 0      0             10.0.0.20:50020          198.51.100.200:443 uid:101 ino:41002 sk:1002 cgroup:/system.slice <->\n\t cubic rto:212 bytes_sent:70 bytes_received:80";

const linuxLooks = [
  [
    socket("ESTAB", "10.0.0.20:50001", "192.0.2.10:443", node, [1000, 500]),
    socket("ESTAB", "10.0.0.20:50002", "198.51.100.7:443", codex, [5000, 2000]),
    socket("ESTAB", "[2001:db8:0:1::20]:50003", "[2001:db8::53]:443", python, [300, 100]),
    socket("ESTAB", "10.0.0.20:50004", "203.0.113.9:8443", notes, [10_000, 9000]),
    'tcp   LISTEN 0     128                 0.0.0.0:8000                 0.0.0.0:* users:(("python3",pid=1301,fd=3)) uid:1000 ino:41003 sk:1003 <->',
    ...steady,
    other,
  ],
  [
    socket("ESTAB", "10.0.0.20:50001", "192.0.2.10:443", node, [3000, 900]),
    socket("CLOSE-WAIT", "10.0.0.20:50006", "198.51.100.80:80", make, [700, 90]),
    socket("ESTAB", "10.0.0.20:50002", "198.51.100.7:443", codex, [5000, 2000]),
    socket("ESTAB", "[2001:db8:0:1::20]:50003", "[2001:db8::53]:443", python, [600, 250]),
    socket("ESTAB", "10.0.0.20:50004", "203.0.113.9:8443", notes, [400, 100]),
    ...steady,
    other,
  ],
  [
    socket("ESTAB", "10.0.0.20:50001", "192.0.2.10:443", node, [9000, 1500]),
    socket("SYN-SENT", "10.0.0.20:50007", "198.51.100.7:8443", codex, [100, 50]),
    socket("ESTAB", "[2001:db8:0:1::20]:50003", "[2001:db8::53]:443", python, [600, 250]),
    socket("ESTAB", "10.0.0.20:50004", "203.0.113.9:8443", notes, [900, 300]),
    ...steady,
    other,
  ],
].map((lines) => `${lines.join("\n")}\n`);

type Owner = Record<string, unknown> & { kind: string };
/** A connection to another machine as a look is expected to find it, and what moved since the last. */
export type Expected = {
  pid: number | null;
  process: string | null;
  owner: Owner;
  remote: string;
  port: number;
  protocol: "tcp" | "udp";
  movedIn: number | null;
  movedOut: number | null;
};

type Holder = Pick<Expected, "pid" | "process" | "owner">;
type Holders = Record<"node" | "make" | "agent" | "terminal" | "app", Holder>;

/** The connections outside of each look, with the bytes of its interval. */
function expectedOf(by: Holders, udp: Array<[number | null, number | null]>): Expected[][] {
  const at = (
    holder: Holder,
    remote: string,
    port: number,
    [movedIn, movedOut]: [number | null, number | null],
    protocol: "tcp" | "udp" = "tcp",
  ): Expected => ({ ...holder, remote, port, protocol, movedIn, movedOut });
  return [
    [
      at(by.node, "192.0.2.10", 443, [0, 0]),
      at(by.agent, "198.51.100.7", 443, [0, 0]),
      at(by.terminal, "2001:db8::53", 443, [0, 0]),
      at(by.app, "203.0.113.9", 8443, [0, 0]),
      at(by.app, "203.0.113.9", 443, udp[0] ?? [0, 0], "udp"),
    ],
    [
      at(by.node, "192.0.2.10", 443, [2000, 400]),
      at(by.make, "198.51.100.80", 80, [700, 90]),
      at(by.agent, "198.51.100.7", 443, [0, 0]),
      at(by.terminal, "2001:db8::53", 443, [300, 150]),
      // The counter fell from 10,000: another connection, all of it new.
      at(by.app, "203.0.113.9", 8443, [400, 100]),
      at(by.app, "203.0.113.9", 443, udp[1] ?? [0, 0], "udp"),
    ],
    [
      at(by.node, "192.0.2.10", 443, [6000, 600]),
      at(by.agent, "198.51.100.7", 8443, [100, 50]),
      at(by.terminal, "2001:db8::53", 443, [0, 0]),
      at(by.app, "203.0.113.9", 8443, [500, 200]),
      at(by.app, "203.0.113.9", 443, udp[2] ?? [0, 0], "udp"),
    ],
  ];
}

const run7 = { kind: "run", runId: "run-7", agent: "claude", sessionId: "s-run-7" };
const run12 = { kind: "run", runId: "run-12", agent: "claude", sessionId: "s-run-12" };
const none: [null, null] = [null, null];

/** The desk runs ps: its own row says who the person is, though on a Mac ps is root's. */
const psOf = (pid: number, desk: number, user: string, command: string) =>
  `${pid} ${desk} ${pid} 0 ?? ${user} Sun Nov 29 09:00:00 2026 0.0 1024 ${command}\n`;

export const macos = {
  platform: "macos",
  looks: macosLooks,
  processes: owningMacos.processes + psOf(990, 510, "root", "/bin/ps -axww"),
  ps: 990,
  runs: owningMacos.feeds.runs,
  terminals: owningMacos.feeds.terminals,
  run: "run-7",
  expected: expectedOf(
    {
      node: { pid: 602, process: "node", owner: run7 },
      make: { pid: 604, process: "make", owner: run7 },
      agent: { pid: 712, process: "claude", owner: { kind: "agent", program: "claude", pid: 712 } },
      terminal: {
        ...{ pid: 621, process: "python3.12" },
        owner: { kind: "terminal", session: "t-1", title: "zsh" },
      },
      app: { pid: 730, process: "Engine Helper", owner: { kind: "app", name: "Engine" } },
    },
    [
      [0, 0],
      [500, 100],
      [0, 0],
    ],
  ),
};

export const linux: typeof macos = {
  platform: "linux",
  looks: linuxLooks,
  processes: owningLinux.processes + psOf(1990, 1000, "person", "/usr/bin/ps -eww"),
  ps: 1990,
  runs: owningLinux.feeds.runs,
  terminals: owningLinux.feeds.terminals,
  run: "run-12",
  expected: expectedOf(
    {
      node: { pid: 1202, process: "node", owner: run12 },
      make: { pid: 1204, process: "make", owner: run12 },
      agent: { pid: 1102, process: "codex", owner: { kind: "agent", program: "codex", pid: 1102 } },
      terminal: {
        ...{ pid: 1301, process: "python3" },
        owner: { kind: "terminal", session: "t-1", title: "bash" },
      },
      app: { pid: 1450, process: "notes-board", owner: { kind: "app", name: "notes-board" } },
    },
    [none, none, none],
  ),
};

/** The other user's connection, which is in every look at the Linux computer. */
export const otherUsers = (movedIn: number): Expected => ({
  ...{ pid: null, process: null, owner: { kind: "system" }, remote: "198.51.100.200", port: 443 },
  ...{ protocol: "tcp", movedIn, movedOut: movedIn },
});
