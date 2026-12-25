import { describe, expect, it } from "vitest";
import { covers } from "./stub-covers";

const connect = (...hosts: string[]) => ({ permission: "net:connect" as const, hosts });

describe("the stub's covers, as desk-core judges it", () => {
  it("net:connect: a host without a port covers every port of it, one with a port that port only", () => {
    expect(covers(connect("studio.local"), connect("studio.local:5900"))).toBe(true);
    expect(covers(connect("studio.local:5900"), connect("studio.local:5900"))).toBe(true);
    expect(covers(connect("studio.local:5900"), connect("studio.local:5901"))).toBe(false);
    expect(covers(connect("studio.local:5900"), connect("studio.local"))).toBe(false);
    expect(covers(connect("*.example.com"), connect("mac.example.com:5900"))).toBe(true);
    expect(covers(connect("192.0.2.10"), connect("192.0.2.11:5900"))).toBe(false);
    expect(
      covers({ permission: "net:fetch", hosts: ["studio.local"] }, connect("studio.local")),
    ).toBe(false);
  });

  it("db:connect: hosts and ports as net:connect, and neither covers the other", () => {
    const db = (...hosts: string[]) => ({ permission: "db:connect" as const, hosts });
    expect(covers(db("db.example.test"), db("db.example.test:5432"))).toBe(true);
    expect(covers(db("db.example.test:5432"), db("db.example.test:6432"))).toBe(false);
    expect(covers(db("*"), db("db.example.test:5432"))).toBe(true);
    expect(covers(connect("db.example.test"), db("db.example.test:5432"))).toBe(false);
    expect(covers(db("db.example.test"), connect("db.example.test:5432"))).toBe(false);
  });

  it("fs:work: a folder covers what is in it and nothing beside it, and edit covers read", () => {
    const work = (access: "read" | "edit", ...folders: string[]) => ({
      permission: "fs:work" as const,
      folders,
      access,
    });
    const shop = work("edit", "~/src/shop");
    expect(covers(shop, work("edit", "~/src/shop"))).toBe(true);
    expect(covers(shop, work("read", "~/src/shop/packages/web"))).toBe(true);
    expect(covers(work("read", "~/src/shop"), work("edit", "~/src/shop"))).toBe(false);
    expect(covers(shop, work("read", "~/src/shop-old"))).toBe(false);
    expect(covers(shop, work("read", "~/src"))).toBe(false);
    expect(covers(shop, work("read", "~/src/shop", "~/src/other"))).toBe(false);
    // A name, never a pattern; and never another permission of the folder's.
    expect(covers(work("edit", "~/src/*"), work("read", "~/src/shop"))).toBe(false);
    expect(covers(shop, { permission: "fs:read", paths: ["~/src/shop/a.txt"] })).toBe(false);
    expect(covers({ permission: "fs:write", paths: ["~/**"] }, shop)).toBe(false);
  });
});
