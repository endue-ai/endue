// What each fuzz target starts from (#927): documents of the vectors under specs/, and cases as the
// crates' own tests have them. The search changes them.

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const specs = resolve(import.meta.dirname, "../specs");

/** The documents of the valid vectors in a spec that are for one of `targets`, each on one line. */
function vectors(/** @type {string} */ spec, /** @type {string[]} */ ...targets) {
  const folder = join(specs, spec, "v0/vectors/valid");
  return readdirSync(folder)
    .map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")))
    .filter(({ target }) => targets.includes(target))
    .map(({ instance }) => JSON.stringify(instance));
}

const manifests = [
  ...vectors("app", "AppManifest"),
  ...vectors("connector", "ConnectorManifest").map(
    (connector) => `{"id":"a.b","version":"1.0.0","kind":"connector","connector":${connector}}`,
  ),
];

const session = `{"type":"session_meta","payload":{"id":"01a1","cwd":"/home/a"}}
{"type":"response_item","payload":{"role":"user","content":[{"type":"input_text","text":"hé"}]}}

[1]
not JSON
{"cut`;

/** A line four times, as zstd compresses it. */
const compressed = Buffer.from(
  "KLUv/SCkLQEA4HsidHlwZSI6InVzZXIiLCJ0ZXh0IjoiYSAifQoCAJipdNThxg==",
  "base64",
);

/** `size` in as many bytes, the greatest first. */
const big = (/** @type {number} */ size, /** @type {number} */ bytes) =>
  Buffer.from(size.toString(16).padStart(2 * bytes, "0"), "hex");
const bytes = (/** @type {(string | Buffer)[]} */ ...parts) =>
  Buffer.concat(
    parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : part)),
  );

/** A block of a JPEG, a PNG or a WebP. */
const segment = (/** @type {Buffer} */ data) => bytes("\xff\xe1", big(data.length + 2, 2), data);
const chunk = (/** @type {string} */ kind, /** @type {string} */ data) =>
  bytes(big(data.length, 4), kind, data, "\0\0\0\0");
const riff = (/** @type {string} */ kind, /** @type {string} */ data) =>
  bytes(kind, big(data.length, 4).reverse(), data);

/** The camera's make, and where the picture was taken: at 38, its latitude at 56. */
const tiff = [
  "MM\0\x2a\0\0\0\x08",
  "\0\x02\x01\x0f\0\x02\0\0\0\x04Cam\0\x88\x25\0\x04\0\0\0\x01\0\0\0\x26\0\0\0\0",
  "\0\x01\0\x02\0\x05\0\0\0\x03\0\0\0\x38\0\0\0\0",
  "\0\0\0\x25\0\0\0\x01\0\0\0\x21\0\0\0\x01\0\0\0\x07\0\0\0\x01",
].join("");
const webp = bytes(
  "WEBP",
  riff("VP8X", "\x0c\0\0\0\0\0\0\0\0\0"),
  riff("VP8 ", "data"),
  riff("EXIF", "MM\0\x2a"),
  riff("XMP ", "<x/>"),
);

/** @type {Record<string, (string | Buffer)[]>} */
export const SEEDS = {
  desk_socket: [
    ...vectors("bridge", "BridgeRequest", "BridgeResponse", "BridgeEvent"),
    '{"id":1,"method":"socket.agent","params":{"agent":"claude"}}',
  ],
  page_message: [
    '{"id":7,"cmd":"desk_ready","args":{"status":"desk ready"}}',
    '{"id":1,"cmd":"desk_start"}',
  ],
  file_range: ["bytes=10-19", "Bytes = 10 - 19", "bytes=90-", "bytes=-5", "bytes=0-1,5-9"],
  app_manifest: manifests,
  hosted_manifest: manifests,
  update_manifest: vectors("update", "ReleaseIndex", "ReleaseManifest"),
  event_stream: [
    "﻿data: a\n\ndata: b\r\n\r\ndata: c\r\r",
    ": comment\nevent: added\nid: 7\nretry: 1500\ndata: one\ndata: two\n\n",
  ],
  proxy_answer: ["DIRECT", "PROXY proxy.example:8080; DIRECT", "HTTPS [::1]:443", "SOCKS5 a:1"],
  console_output: ["\x1b[?9001h\x1b[6na\x1b[6nb", "abc\x1b[1mdef\x1b["],
  native_lines: vectors("surface", "CompositorMessage", "SurfaceMessage").map(
    (line) => `${line}\n`,
  ),
  agent_lines: [session, compressed],
  picture: [
    bytes(
      "\xff\xd8",
      segment(bytes("Exif\0\0", tiff)),
      segment(bytes("http://ns.adobe.com/xap/1.0/\0<x/>")),
      "\xff\xda\0\x02data\xff\xd9",
    ),
    bytes(
      "\x89PNG\r\n\x1a\n",
      chunk("IHDR", "thirteen of it"),
      chunk("eXIf", tiff),
      chunk("iTXt", "XML:com.adobe.xmp\0<x/>"),
      chunk("IEND", ""),
    ),
    bytes("RIFF", big(webp.length, 4).reverse(), webp),
  ],
  theme_value: [
    "#141416",
    "#00000080",
    "rgba(182, 163, 245, 0.12)",
    "hsl(210deg 100% 50% / 12%)",
    "oklch(0.7 0.12 145)",
    "color-mix(in srgb, color-mix(in srgb, #000, #fff 30%) 20%, rgb(1 2 3) 70%)",
    "1.5rem",
    "inset 0 -2px 0 #b6a3f5, 0 8px 24px -4px rgba(0, 0, 0, 0.45)",
    "linear-gradient(135deg, #102030, transparent)",
  ],
  theme_tokens: [
    "radiusLg: 12px\ntoastRadius: var(--desk-radius-lg)\nshadowMd: 0 8px 24px #000",
    'textSm: 14px\nfontSans: "Inter", sans-serif\nblur: 20px\nbackdrop: linear-gradient(#000, #fff)',
    "card: #1d1c19\nsurface: color-mix(in srgb, var(--desk-card, var(--desk-ink)) 85%, transparent)",
    "loopA: var(--desk-loop-b)\nloopB: var(--desk-loop-a) var(--desk-nowhere, 6px)",
  ],
  keys: ["Mod+K Mod+S", "Ctrl+C p f", "Control+Shift+?", "Meta++", "Alt+Option+é", "Escape"],
};
