// @vitest-environment jsdom
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { addressOf, SOURCES } from "../ui/download.js";
import { START } from "./fixtures";
import { $, $$, createDisk, mount, PLACES } from "./harness";
import { ANSWERS, countries, inUse } from "./places-fixtures";

const text = (selector: string) => ($(selector).hidden ? "" : ($(selector).textContent ?? ""));
const country = SOURCES.find(({ id }) => id === "dbip-country");
const OLD = `${PLACES}/places-2026-11-01.mmdb`;
const answer = (bytes: Uint8Array, status = 200) => ({
  ...{ status, headers: {}, bodyEncoding: "base64" },
  body: Buffer.from(gzipSync(bytes)).toString("base64"),
});

/** A server whose answers the test hands out, one fetch at a time. */
function server() {
  const asked: Array<{ url: string; scope: unknown; resolve: (answer: unknown) => void }> = [];
  const web = (params: { url: string; scope: unknown }) =>
    new Promise((resolve) => asked.push({ ...params, resolve }));
  return { asked, web };
}

/** Let a download that came go on until its file is taken or refused. */
async function done(window: Awaited<ReturnType<typeof mount>>) {
  const busy = () => window.files.state.busy || window.download.state.phase === "fetching";
  // Unzipping runs on zlib's own threads, so a busy machine needs real time, not more turns.
  const until = performance.now() + 5_000;
  while (busy() && performance.now() < until) await window.settle();
  await window.settle();
}

const review = () => $$('[data-act="review"]')[0]?.click();
const start = (id = "dbip-country") => $(`#offers button[data-source="${id}"]`).click();
const methods = (window: { calls: string[] }) =>
  window.calls.filter((one) => /^(net\.|perm\.)/.test(one));

it("nothing is fetched and no grant is asked before the review's button", async () => {
  const { web } = server();
  const window = await mount({ web });
  review();
  await window.settle();
  expect($("#review").hidden).toBe(false);
  expect($$("#offers li")).toHaveLength(SOURCES.length);
  expect(methods(window)).toEqual([]);
  $("#review-cancel").click();
  expect($("#review").hidden).toBe(true);
  expect(methods(window)).toEqual([]);
  window.close();
});

it("the review shows the address, size, licence and attribution of sources.json", async () => {
  const window = await mount();
  review();
  await window.settle();
  for (const source of SOURCES) {
    const offer = $(`#offers li[data-id="${source.id}"]`).textContent ?? "";
    expect(offer).toContain(source.name);
    expect(offer).toContain(addressOf(source, START));
    expect(offer).toContain(source.licence);
    expect(offer).toContain(source.attribution);
  }
  expect(text("#offers")).toContain(
    "https://download.db-ip.com/free/dbip-country-lite-2026-11.mmdb.gz",
  );
  expect(text(`#offers li[data-id="dbip-country"]`)).toMatch(/about 8 MB/);
  expect(text(`#offers li[data-id="dbip-country"]`)).toContain("The country of each address");
  window.close();
});

it("cancelling leaves no partial file", async () => {
  const { asked, web } = server();
  const disk = createDisk();
  const window = await mount({ disk, web });
  review();
  start();
  await window.settle();
  expect(asked).toHaveLength(1);
  expect(text("#review-state")).toContain("Downloading DB-IP IP to Country Lite");
  $("#review-cancel").click();
  asked[0]?.resolve(answer(countries()));
  await done(window);
  expect(disk.places()).toEqual([]);
  expect(window.calls.filter((one) => one === "fs.write" || one === "fs.copy")).toEqual([]);
  expect(window.store.has("places")).toBe(false);
  expect($("#review").hidden).toBe(true);
  window.close();
});

it("a finished file replaces the old one only after it reads correctly", async () => {
  const { asked, web } = server();
  const disk = createDisk();
  const old = inUse(disk, countries(), {
    holds: ["places"],
    source: "dbip-country",
    type: "DBIP-Country-Lite",
  });
  const window = await mount({ disk, web, store: { places: old } });
  await window.settle();

  // An answer that is no database: the old file stays in use, and the window says why.
  review();
  start();
  await window.settle();
  asked[0]?.resolve(answer(new TextEncoder().encode("<html>maintenance</html>")));
  await done(window);
  expect(text("#db-state")).toContain("That file is not a database of places");
  expect(window.store.get("places")).toEqual(old);
  expect(disk.places()).toEqual(["places-2026-11-01.mmdb"]);

  // A good one is written, read, put in use, and only then is the old one trashed.
  review();
  start();
  await window.settle();
  const newer = countries({ built: Date.UTC(2026, 10, 20) });
  expect(asked).toHaveLength(2);
  asked[1]?.resolve(answer(newer));
  await done(window);
  const path = `${PLACES}/places-2026-11-20.mmdb`;
  expect(window.store.get("places")).toMatchObject({
    places: { path, source: "dbip-country", brought: "downloaded", type: "DBIP-Country-Lite" },
  });
  expect(disk.places()).toEqual(["places-2026-11-20.mmdb"]);
  expect([...disk.trashedBytes.keys()]).toEqual([OLD]);
  const at = (test: (call: (typeof disk.calls)[number]) => boolean) => disk.calls.findIndex(test);
  const written = at(({ method, path: one }) => method === "fs.write" && one === path);
  const read = at(({ method, path: one }) => method === "fs.read" && one === path);
  const trashed = at(({ method, path: one }) => method === "fs.trash" && one === OLD);
  expect(disk.calls[written]).toMatchObject({ append: false, there: false, encoding: "base64" });
  expect(written).toBeLessThan(read);
  expect(read).toBeLessThan(trashed);
  expect(await window.places.lookup("2001:db8::99")).toEqual({ country: "KR" });
  expect(text("#credit")).toContain("IP Geolocation by DB-IP (db-ip.com)");
  window.close();
});

it("a fetch goes only to the chosen source's hosts", async () => {
  const { asked, web } = server();
  const window = await mount({ web });
  review();
  start("dbip-asn");
  await window.settle();
  const asn = SOURCES.find(({ id }) => id === "dbip-asn");
  const scope = { permission: "net:fetch", hosts: asn?.hosts };
  expect(window.requests).toEqual([
    expect.objectContaining({ permission: scope, duration: "always" }),
  ]);
  // This month's file is not out yet: the month before is fetched, from the same host.
  asked[0]?.resolve({ status: 404, headers: {}, body: "", bodyEncoding: "utf8" });
  await window.settle();
  for (const one of asked) {
    expect(one.scope).toEqual(scope);
    expect(asn?.hosts).toContain(new URL(one.url).host);
  }
  expect(asked.map(({ url }) => url)).toEqual([
    "https://download.db-ip.com/free/dbip-asn-lite-2026-11.mmdb.gz",
    "https://download.db-ip.com/free/dbip-asn-lite-2026-10.mmdb.gz",
  ]);
  expect(country?.hosts).toEqual(["download.db-ip.com"]);
  // Refused, it says so and fetches nothing.
  asked[1]?.resolve({ status: 503, headers: {}, body: "", bodyEncoding: "utf8" });
  await done(window);
  // It says why, and that a file of one's own does as well.
  expect(text("#review-state .desk-error-title")).toBe(
    "The download did not finish. The service had a problem of its own. Try again in a while. You can also choose a file you have.",
  );
  expect(text("#review-state pre")).toBe("HTTP 503");
  window.grant(false);
  start("dbip-country");
  await window.settle();
  expect(asked).toHaveLength(2);
  expect(text("#review-state")).toContain("Traffic is not allowed to reach download.db-ip.com");
  expect($("#review-state .desk-error-panel").dataset.tone).toBe("attention");
  expect(ANSWERS).toBeTruthy();
  window.close();
});
