import { describe, expect, it } from "vitest";
import { join, maskCommand, READERS } from "../lib/index.js";

const line = (command: string) =>
  `  900     1   900      0 ??       person   Sun Nov 29 08:00:02 2026   0.0   1024 ${command}\n`;

describe("masking", () => {
  it("masks an option's value, a NAME=value argument and a URL's user info, and counts three", () => {
    const values = ["sk-live-4f9a", "hunter2", "alice:s3cr3t"];
    const command = `serve --api-key ${values[0]} PASSWORD=${values[1]} https://${values[2]}@host/`;
    const masked = { command: "serve --api-key ••• PASSWORD=••• https://•••@host/", masked: 3 };
    expect(maskCommand(command)).toEqual(masked);
    for (const readers of Object.values(READERS)) {
      const processes = readers.processes.parse(line(command));
      expect(processes[0]).toMatchObject(masked);
      const sample = { platform: "macos", user: "person", at: "2026-11-29T09:00:00Z" };
      const answer = join({ ...sample, processes });
      expect(answer.processes[0]).toMatchObject(masked);
      for (const value of [...values, "alice", "s3cr3t"])
        expect(JSON.stringify([processes, answer])).not.toContain(value);
    }
  });

  it("masks each name in each form, and nothing else", () => {
    const names = [
      "token",
      "client-secret",
      "db_password",
      "PASSWD",
      "key",
      "X-Auth",
      "credentials",
    ];
    for (const name of names) {
      const mask = (command: string) => maskCommand(command);
      expect(mask(`run --${name} v1 x`)).toEqual({ command: `run --${name} ••• x`, masked: 1 });
      expect(mask(`run --${name}=v1 x`)).toEqual({ command: `run --${name}=••• x`, masked: 1 });
      expect(mask(`run -${name} v1 x`)).toEqual({ command: `run -${name} ••• x`, masked: 1 });
      expect(mask(`env ${name}=v1 x`)).toEqual({ command: `env ${name}=••• x`, masked: 1 });
    }
    // An option's next word is its value whatever it starts with; spacing stays as it was.
    expect(maskCommand("run --token -v1  x")).toEqual({ command: "run --token •••  x", masked: 1 });
    expect(maskCommand("run --url=postgres://me:pw@db/x?a=1")).toEqual({
      ...{ command: "run --url=postgres://•••@db/x?a=1", masked: 1 },
    });
    expect(maskCommand("a ftp://me@one http://u:p@two")).toEqual({
      ...{ command: "a ftp://•••@one http://•••@two", masked: 2 },
    });
    // A value that looks like such an option may be one: neither value is shown.
    for (const command of ["run --auth --password hunter2", "run --token -key1 hunter2"])
      expect(maskCommand(command)).toEqual({
        ...{ command: command.replace(/(--\w+) .*$/, "$1 ••• •••"), masked: 2 },
      });
    // One value is counted once, whatever is inside it; what stands before it is masked too.
    expect(maskCommand("run DB_PASSWORD=x://a:b@c?d=e --to=x://a:b@c?token=v&n=1")).toEqual({
      ...{ command: "run DB_PASSWORD=••• --to=x://•••@c?token=•••", masked: 3 },
    });
    for (const plain of [
      "node server.js --port 3000",
      "git -c user.name=me log",
      "a http://host/@x",
      "run --token= key= TOKEN",
    ])
      expect(maskCommand(plain)).toEqual({ command: plain, masked: 0 });
  });
});
