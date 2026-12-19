# endue crash v0

What a desk sends endue's platform about a crash, once the person allowed it on the crash card
(ADR 0826). `upload.schema.json` holds `CrashReport` (the file desk-crash writes to
`<data>/crashes/<time>.json`), `CrashDevice` (what the computer is) and `CrashUpload` (the body that
sends one). v0 may break on any minor release (ADR 0004).

**Endpoint.** `POST {platform}/api/v1/crash-reports` with `Content-Type: application/json` and a
`CrashUpload` body of at most 64 KiB; `{platform}` is `DESK_ENDUE_PLATFORM_URL`, endue's
(`https://platform.endue.ai`) otherwise. The desk sends no account; the platform knows the install
only by its random `install` id.

**Answers.** `202` with `{ "data": { "id", "duplicate" } }`: stored, or already stored
(`duplicate: true`), by `report.id`. The desk reads only the status and marks the report sent. `400`
(not this contract) and `413` (too large): the desk marks it refused and never sends it again. `408`,
`425`, `429` (the gateway allows 60 an hour from one address), `404` (a platform that does not take
reports yet), a `5xx` (also while the platform cannot store yet) or no answer: the desk tries again
at its next start or report.

**What leaves the computer.** Only what the person sees with Show report on the card: the redacted
report (every path under the home folder as `~`), its `device` (the OS and its version, the model,
the chip, the cores, the memory installed and in use, its pressure, the time since start, the load
and the free space of the home folder's disk) and the install id. Never the computer's name, a serial
number, a hardware id, an address or the person's account (ADR 0795).

**Unknown fields** are allowed in a report and its device: the platform keeps the report whole, so a
newer desk can add a field before the platform knows it.
