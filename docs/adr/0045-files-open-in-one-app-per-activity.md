---
status: accepted
date: 2026-11-01
decision-makers: Team endue
---

# Files open in one app per activity

## Context and Problem Statement

The desk's first goal is one application that can read every file a person has. There are
thousands of file extensions, from many vendors, and most people meet the same content in several
of them: a budget arrives as Excel, Numbers, a Google Sheets shortcut or a CSV. How are formats
grouped into apps, what does "opens" promise for each format, and where does the parsing code
come from?

## Decision Drivers

* One interface per kind of content: a person reading a table should not learn three viewers
* Every file opens: a damaged or unsupported file still says what it is
* App folders run as they are (ADR 0012): no build step, the frame's CSP (no eval, no network,
  no WebAssembly, no nested frames)
* The community format: built-in file apps use only the public SDK, as a community app would
* Small, reviewable apps that agents and people can work on in parallel (ADR 0015)

## Considered Options

* One app per activity (what a person does with the file), formats grouped under it
* One app per vendor or format family (an "Office" app, an "Apple iWork" app)
* One universal viewer app with a renderer per format
* Converting files in the core (or with system tools such as Quick Look) and showing the result

## Decision Outcome

Chosen option: "one app per activity", because the interface follows the content, not the
vendor, and each app stays small enough to finish.

The first nine:

| App | Activity | Formats (examples) |
| --- | --- | --- |
| `endue.sheets` | read a table | xlsx, xls, numbers, ods, csv, tsv, Lotus, Quattro, gsheet |
| `endue.docs` | read a document | docx, doc, pages, odt, rtf, hwp, hwpx, gdoc |
| `endue.slides` | read a presentation | pptx, ppt, key, odp, gslides |
| `endue.reader` | read pages and books | pdf, xps, epub, mobi, azw3, fb2, cbz |
| `endue.images` | look at an image | png, jpeg, heic, webp, avif, RAW previews, exr, dicom, fits |
| `endue.player` | watch and listen | mp4, mov, mkv, mp3, flac, midi, subtitles, playlists |
| `endue.data` | inspect structured data | json, yaml, toml, xml, plist, env, hcl, cbor |
| `endue.archives` | look inside a container | zip, tar, 7z, iso, deb, rpm, pkg, dmg |
| `endue.web` | read a saved page | html, mhtml, webarchive, warc, url, lnk, rss |

Rules every file app follows:

* Read first, edit later. Each app answers `desk.files.visit`, `revert`, `buffers.show` and
  `closed`, and refuses `save` until its editor exists.
* Four tiers per format, said in the app's README and the surface: full (drawn as the author
  saw it), text only (the words without layout, for example Word 97 and HWP 5.0), preview (an
  image the file carries, for example Pages and Keynote), details (name, size, detected format and
  one sentence on why it is not drawn). Every file opens as at least its details.
* The format comes from the file's first bytes, then its extension. The desk's opener matches
  extensions case-insensitively when no rule matches as written (`IMG_0001.JPG`).
* No default file grants. The first file in a folder asks for that folder once (`perm.request`),
  as `endue.notes` does.
* File apps autoload (ADR 0046): off at start, on when a file they claim opens, off again when
  their last buffer closes, so the desk holds no empty viewer windows.
* Own parsers by default. A library is vendored into the app folder (ADR 0037's pattern) only
  where writing one is unrealistic: pdf.js (ADR 0042) and SheetJS (ADR 0043). Never WebAssembly,
  which the frame's CSP forbids.
* Large files do not pass through the bridge whole: ranged reads and short-lived file URLs
  (ADR 0041) serve the player and the archive browser.
* Untrusted markup (web pages, e-books, feeds) is sanitized by an allowlist and drawn in a shadow
  root, never in the frame's own document as raw HTML (ADR 0044).

Extensions left out on purpose: `*.ts` (TypeScript far more often than MPEG transport streams;
`*.m2ts` and `*.mts` are claimed), `*.sub` (MicroDVD subtitles or VobSub images), `*.show`.

### Consequences

* Good, because a person meets one grid, one page view, one player, whatever produced the file.
* Good, because each app is a folder of its own: nine authors worked in parallel without
  touching each other's files.
* Good, because a community app can take over an activity, or add formats to it, by layering
  `contributes.files` rules.
* Bad, because some code still repeats across apps: each file app keeps its own ZIP reader, and
  docs, slides and archives their own compound-file readers. Decoders more than one app needs moved
  to the library app `endue.formats` (ADR 0049).
* Update (2026-11-02): formats that first opened as details only now read. RAR (ADR 0051), DjVu, CB7
  and CBR, the files inside disk images (VHD, VHDX, VMDK, QCOW2, DMG; FAT, exFAT, ext, NTFS, HFS+, APFS),
  Snaps, AppImages and WIMs go through `endue.formats`; Word 97, HWP 5.0 and PowerPoint 97 show their
  formatting; video and audio WebKit cannot play are remuxed or decoded in WebAssembly (ADR 0050);
  large files are read in ranges, worked off the main thread and shown with progress (ADR 0048);
  external links open through `shell.open` (ADR 0047). Still details only: MSI, ARJ and LHA contents
  (listed, not extracted), indirect DjVu documents' other files, and entries over 64 MiB, which
  `fs.write` cannot yet write in parts.

## More Information

Next activities: code (source with highlighting and an outline), design files (psd, sketch, fig),
diagrams (drawio, vsdx, mermaid), 3D and CAD (gltf, stl, step, dwg), maps (geojson, gpx, kml),
fonts, contacts (vcf), logs and captures (log, har, pcap), certificates and keys (pem, p12),
scores (musicxml), datasets (parquet, arrow), notebooks (ipynb), and a binary viewer that opens
whatever no other app claims.

ADR 0012, ADR 0015, ADR 0029, ADR 0037, ADR 0041, ADR 0042, ADR 0043, ADR 0044, ADR 0046, ADR 0047, ADR 0048, ADR 0049, ADR 0050, ADR 0051;
`apps/README.md`.
