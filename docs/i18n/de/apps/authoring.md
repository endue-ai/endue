> Dies ist eine Übersetzung. Bei Abweichungen ist die [englische Fassung](../../../apps/authoring.md) maßgeblich.

# Eine endue-App schreiben

Eine endue-App ist ein Ordner. Eingebaute Funktionen nutzen genau dasselbe Format; alles, was endue selbst auf
dem Bildschirm tut, kann also auch eine eigene App tun. Diese Seite beginnt mit den Arten von Apps und
ihren Vorlagen, behandelt dann UI-Apps im Detail, danach native Apps und zuletzt Themes;
Tool-Apps (MCP) folgen später.

## Eine Community-App aktualisieren

Behalten Sie die ID im Manifest bei, damit Einstellungen, Berechtigungen und gespeicherte Einträge derselben App zugeordnet bleiben.
Benennen Sie das Manifest `app.json` und prüfen Sie es mit `endue app validate <folder>`.
Verwenden Sie in der Oberfläche `@endue-ai/app-sdk` und in der Import Map `/_desk/app-sdk.js`.
Gleichen Sie Bridge-Aufrufe und Berechtigungen mit `specs/bridge` ab.
Bauen Sie Wasm-Komponenten mit den Worlds aus `specs/wit` neu, führen Sie `endue app test <folder>` aus und veröffentlichen Sie eine neue Version.
Der Desktop konvertiert seine eigenen Daten beim ersten Start.
Jede Oberfläche erhält einen neuen Browser-Ursprung. Speichert Ihre App Nutzerdaten direkt in
`localStorage` oder IndexedDB, bieten Sie in der bisherigen Version einen Export und in der neuen Version einen Import an.

## Mit einer Vorlage beginnen

`create-app` legt einen Ordner einer Art an, der `endue app validate` besteht und einen Test mitbringt
(`pnpm create @endue-ai/app`, sobald das Paket veröffentlicht ist):

```bash
pnpm --filter @endue-ai/create-app build
node packages/create-app/dist/create-app.js ../my-app --kind ui
cargo run -p desk-cli -- app validate ../my-app
cargo run -p desk-cli -- app test ../my-app
```

| Art | Was es ist | Beispiel |
| --- | --- | --- |
| `ui` | Eine Seite in einem isolierten Frame, auf dem SDK (der Rest dieser Seite) | `examples/app-hello-ui` |
| `logic` | Eine Wasm-Komponente der Welt `desk:host`, in Rust (ADR 0019) | `examples/app-hello-wasm` |
| `connector` | Eine Wasm-Komponente der Welt `desk:connector`, die Einträge hereinholt (ADR 0034) | `examples/app-hello-connector` |
| `view` | Eine Ansicht als Daten: was sie zeigt, aus welchen Quellen; ohne Code (ADR 0032) | `examples/app-hello-view` |
| `policy` | Befehle, Tasten und die übrigen Beiträge als Daten; ohne Code (ADR 0017) | die `desk.*`-Richtlinien in `apps/` |
| `theme` | Die Werte des Designsystems mit den Schriften und Bildern, die sie nennen; ohne Code (Ein Theme erstellen, ADR 0056) | `examples/app-hello-theme` |

Die Rust-Arten werden mit dem eigenen Befehl der Sprache gebaut: `cargo build --release` im Ordner, für das
Ziel `wasm32-wasip2` (einmalig `rustup target add wasm32-wasip2`). Die Komponente landet dort, wohin `entry` in
`app.json` zeigt.

Um eine App schon während der Arbeit daran in endue zu sehen, wird endue mit dem eigenen Ordner als
Entwicklungs-App gestartet:

```bash
DESK_DEV_APPS=$PWD/../my-app just dev
```

Wird eine beliebige Datei im Ordner gespeichert, lädt innerhalb einer Sekunde nur diese App neu. Der Rest
von endue und der Zustand der App bleiben, wie sie waren. Ein Ordner, der beim Start von endue leer oder
fehlerhaft ist, erscheint, sobald seine Dateien da oder behoben sind, ohne Neustart.

### Testen mit `endue app test`

`endue app test <folder>` prüft den Ordner wie `validate` und führt dann seine `tests/` auf dem Host aus, der
zu seiner Art passt:

- `ui`, `view`, `policy`, `theme` und die übrigen Arten ohne Wasm: `tests/*.test.js` oder `*.test.ts` mit
  vitest auf dem Test-Host des SDK (`@endue-ai/app-sdk/testing`, siehe Testen unten), in einer
  jsdom-Seite. Das SDK wird über seinen Namen importiert; der getestete Code bleibt frei von diesem Import,
  wie in den Vorlagen (`ui/app.js`, dazu `ui/main.js`, das `defineUiApp(app)` aufruft).
- `logic` und Wasm-`connector`: jede `tests/<name>.test.json` auf einem geskripteten Desktop, dem Harness von
  `desk-app-host`, mit der gebauten Komponente:

```json
{
  "steps": ["start", { "command": { "id": "example.my-logic.greet", "args": { "name": "Ada" } } }],
  "answers": [{ "method": "settings.get", "params": { "key": "greeting" }, "result": "Hi" }],
  "expect": {
    "calls": [
      { "method": "cmd.register", "params": { "id": "example.my-logic.greet" } },
      { "method": "cmd.answer", "params": { "result": "Hi, Ada!" } }
    ]
  }
}
```

`steps` ist, was der Desktop tut: `start`, `command` (`id`, `args`) und `event` (`name`, `data`) für ein
Logik-App, `connect` (`instance`, `settings`) und `sync` (`instance`) für einen Connector. Jeder Import, den
die App aufruft, wird als Bridge-Aufruf `{ method, params }` aufgezeichnet (`fs.read { path }`,
`cmd.answer { invocationId, result }`) und vom ersten Eintrag in `answers` beantwortet, dessen `method` passt
und dessen `params` der Aufruf enthält: mit `result` oder mit `error`
(`{ "code": "not_found", "message": "…" }`). Ein Aufruf, den nichts beantwortet, erhält die leere Antwort:
nichts, `null`, `[]` oder eine neue id; `store.get` liefert, was die App gespeichert hat; Dateien und
Netzwerk antworten mit `not_found` und `unsupported`. Die Aufrufe in `expect.calls` müssen in dieser
Reihenfolge erfolgt sein, und die `expect.items` eines Connectors müssen unter den Einträgen sein, die seine
Synchronisierungen gebracht haben; jeder passt, wenn er enthält, was dort steht. Ein Fehlschlag nennt, was
erwartet wurde, und listet, was stattdessen kam.

## Der Ordner

| Pfad | Erforderlich | Zweck |
| --- | --- | --- |
| `app.json` | ja | Das Manifest: id, version, kind, entry, permissions, surfaces |
| `ui/index.html` | ja (der `entry`) | Die Seite, die endue in einen Sandbox-Frame lädt |
| `ui/*.js`, `ui/*.css` | nein | Eigener Code und Styles, relativ zum Einstiegspunkt geladen |
| `README.md` | empfohlen | Was die App tut, welche Berechtigungen es anfordert und warum |

Das Manifest folgt `specs/app/v0/app.schema.json`:

```json
{
  "id": "example.my-app",
  "version": "0.1.0",
  "kind": "ui",
  "entry": "ui/index.html",
  "permissions": [{ "permission": "fs:read", "paths": ["~/Documents/**"] }],
  "surfaces": [{ "id": "main", "title": "My app", "placement": "center" }]
}
```

IDs sind kleingeschrieben und folgen der Reverse-Domain-Notation (`example.my-app`). Der Einstiegspunkt
bleibt innerhalb des Ordners.

## Das SDK

Das SDK wird über eine Import-Map in der Einstiegsseite importiert; endue stellt es unter
`/_desk/app-sdk.js` bereit:

```html
<script type="importmap">
  { "imports": { "@endue-ai/app-sdk": "/_desk/app-sdk.js" } }
</script>
<script type="module" src="./main.js"></script>
```

```js
import { defineUiApp } from "@endue-ai/app-sdk";

defineUiApp({
  async mount({ appId, bridge, state }) {
    const saved = state.get() ?? { count: 0 };   // survives reloads of this surface
    state.set({ count: saved.count + 1 });
    const { grants } = await bridge.call("perm.query", {});
    bridge.onEvent((event) => console.log(event.event));
  },
});
```

`bridge.call(method, params)` erreicht den Kern. Aufrufe im selben Tick werden gemeinsam in einer Nachricht
übertragen. Ein abgelehnter Aufruf wird mit einem `BridgeCallError` zurückgewiesen, dessen `code`
beispielsweise `permission_denied` ist.

Eine Oberfläche, die eine Weile niemand gesehen hat (hinter anderen Fenstern, außerhalb des Bildschirms),
kann entladen werden, um Speicher zu sparen, und lädt erneut, sobald sie sich zeigt (ADR 0070). Um so
zurückzukommen, wie sie war, registrieren Sie, was bleiben soll: `surface.onUnload(() => ({ open, caret,
scroll }))` beantwortet das `ui.surface.state` des Desktops mit JSON bis 64 KiB, und die neu geladene Seite
findet es in `surface.restored`. Ohne Anbieter kommt sie kalt zurück; `state` oben kommt weiterhin zurück.

Das SDK beantwortet die Pings des Desktops (`desk:ping`) von selbst, sobald es geladen ist, sodass das Warten
auf einen langsamen Aufruf nie wie ein Hänger aussieht. Ein Frame, der 5 Sekunden lang nicht antwortet,
bekommt auf seinem Fenster „Reagiert nicht“ mit Warten und Beenden, und Neu laden holt ihn mit seinem
letzten `state` zurück (#39).

### Der Origin Ihrer Oberfläche

Jede Oberfläche lädt auf einem eigenen Origin, damit eine Engine, die Sites isoliert, jedem Fenster einen
eigenen Prozess geben kann: `desk-app-surface://<surface>.<label>/<id>/<path>` unter macOS und Linux,
`http://desk-app-surface.<surface>.<label>.localhost/<id>/<path>` unter Windows. `<surface>` ist die `id` der
Oberfläche (`main`, wenn Sie keine deklarieren); `<label>` ist Ihre App-ID, in der jedes `-` verdoppelt
und danach jeder `.` als ein `-` geschrieben wird, aus `example.my-app` wird also `example-my--app`.
Der Pfad behält `/<id>/`, daher lösen sich relative URLs, `import.meta.url`, die `/_desk/`-Pfade der
Import-Map und die URLs von `fs.url` wie bisher auf. Auf Ihrem Origin antwortet ein Pfad unter der ID
eines anderen Apps mit 403, außer dem einer Bibliothek (ADR 0049) und denen der Apps, die Ihr Manifest
unter `imports` nennt (`"imports": ["endue.eris"]`); deren Code läuft dann als Ihrer. Bauen Sie URLs aus relativen Pfaden,
nie aus dem Origin.

### Wörter in der Sprache des Desktops

Der Desktop spricht Englisch, Koreanisch, Japanisch, vereinfachtes Chinesisch, Französisch und Deutsch,
und die Einstellung `desk.language` wählt, welche
(`system`, die Vorgabe, folgt der Sprache des Computers). Liefern Sie Ihre Wörter als
Nachrichtenkataloge mit (ADR 0250, [so geht es](../../apps.md)): eine JSON-Datei je Sprache in einem Ordner, den Ihr Manifest nennt,
`"messages": "messages"`, wobei `en.json` Pflicht ist. Ein Katalog ordnet einer Nachrichten-ID
(`greeting.hello`) einen Text zu oder Pluralformen, die der Parameter `count` wählt
(`{ "one": "{count} file", "other": "{count} files" }`). `{name}` füllt der gleichnamige Parameter. In
der Seite liest `ctx.messages.t("greeting.hello", { name })` die Sprache des Desktops, dann Englisch, dann
die ID. `ctx.messages.language()` nennt die Sprache, und `ctx.messages.onChange` meldet jede Änderung,
damit Sie Ihre Wörter neu zeichnen. `defineUiApp` bindet ein, sobald Ihre Kataloge geladen sind. Das
Format ist `specs/app/v0/messages.schema.json`.

## Wie sich das Fenster einer App öffnet

Eine Oberfläche mit der Platzierung `center` oder `floating` öffnet sich in einem Fenster auf dem
Desktop-Canvas oder in einem eigenen Betriebssystemfenster (ADR 0205). Die Seite und ihre API-Aufrufe
funktionieren in beiden Fällen gleich. Im Block `window` der Oberfläche legen Sie fest, wie sich das
Fenster öffnet (ADR 0226).

```json
"surfaces": [{
  "id": "main", "title": "My app", "placement": "center",
  "window": {
    "size": { "width": 480, "height": 360 },
    "minSize": { "width": 320, "height": 240 },
    "resizable": true,
    "opens": "canvas"
  }
}]
```

| Hinweis | Bedeutung |
| --- | --- |
| `size` | Ihre Seite beim ersten Öffnen des Fensters, in CSS-Pixeln; auf dem Canvas kommen Titelleiste und Rahmen des Desktops hinzu. Danach öffnet sich das Fenster dort, wo die Person es gelassen hat |
| `minSize` | Die kleinste Größe, auf die die Person Ihre Seite bringen kann, mindestens 240 × 160 |
| `resizable` | `false`: Das Fenster hat keinen Rand zum Ziehen und behält die Größe, mit der es sich geöffnet hat |
| `opens` | `canvas` (die Vorgabe): auf dem Desktop. `out`: in einem eigenen Fenster des Betriebssystems, wenn das Fenster in einer Sitzung zum ersten Mal erscheint |

Das sind Hinweise. Ein Platz, den ein Profil oder eine Sitzung gespeichert hat, und das eigene Anordnen
der Person (Füllen, Einrasten, Kacheln) bestimmen die Größe eines Fensters auf dem Canvas, was immer
die Hinweise sagen, und ein in Bereiche geteiltes Fenster folgt seinen Bereichen. Die Person holt jedes
Fenster heraus und wieder zurück („Pop out window“ in der Palette, Window > Move to endue (Move to Desk in v0.3.0)).
`DESK_APP_WINDOWS` geht für einen Start über die Manifeste: `off` lässt jedes Fenster auf dem Canvas,
`on` öffnet jede App außerhalb, und eine Liste von App-IDs öffnet diese außerhalb.
`examples/app-hello-window` läuft auf beide Arten, mit je einem Befehl.

Ein Wechsel nach draußen oder zurück lädt Ihre Seite neu, wie ein Aufwecken: `state` kommt zurück, und
ebenso, was `surface.onUnload` behalten hat. Außerhalb des Canvas ist dreierlei anders:

* Ein Ziehen (`ctx.dnd`) überschreitet den Rand des Betriebssystemfensters nicht. Ziehen innerhalb
  Ihrer Seite und Dateien aus dem Betriebssystem landen wie auf dem Canvas; ein Ziehen, das außerhalb
  des Fensters losgelassen wird, endet mit dem Effekt `none`, und ein Ziehen, das auf dem Canvas
  beginnt, erreicht kein Betriebssystemfenster.
* Was der Desktop die Person fragt, erscheint im Fenster des Desktops, nicht in Ihrem. `desk.palette.pick`
  holt den Desktop nach vorn, und die Antwort kommt zu Ihrer Seite zurück; die Frage einer Berechtigung
  wartet im Desktop.
* Eine Webansicht (`web.*`) erscheint nur im Desktop: Sie endet, wenn ihr Fenster herausgeht.

`desk.files.*` und `desk.buffers.*` arbeiten wie auf dem Canvas: Eine Datei, die in Ihrem Öffner
geöffnet wird, oder ein gezeigter Puffer geht zum Betriebssystemfenster, wo es ist, und macht es zum
Fenster in Benutzung.

Jede App mit einem Fenster kann über `desk.apps.open` mit `{ app: ctx.appId, another: true }`
ein weiteres Fenster öffnen. Dafür braucht sie die Berechtigung `cmd:invoke` für diesen Befehl.
Mit `{ app: ctx.appId, count: 10 }` öffnet sie zehn Fenster. Die Antwort enthält deren IDs in `windows`.
Jedes ist eine eigene Seite, wie die Fenster eines Datei-Öffners
(siehe `per-file` unter Beiträge): Es ruft als Ihr App auf, behält seinen eigenen `state`, liest
seinen Namen in `ctx.instance` und schließt für sich. Nach einem Neustart öffnet der Desktop
die Fenster, die offen waren, an ihrem Platz und unter demselben Namen wieder. Sie teilen sich den
Speicher Ihrer App: Was ein Fenster zeigt, gehört unter einen eigenen Schlüssel.

## Berechtigungen

Der Frame der App läuft in einer Sandbox, die nur Skripte erlaubt: kein Zugriff auf die Seite von endue,
keine Top-Level-Navigation, keine Formulare oder Pop-ups und keine eigenen Netzwerkverbindungen. Jede
Fähigkeit läuft über die Bridge, und jeder Bridge-Aufruf außer `perm.*` trägt den Berechtigungsbereich, den er
benötigt (`params.scope`). Der Kern antwortet nur, wenn die nutzende Person eine Berechtigung erteilt hat, die
diesen Bereich abdeckt.

1. Alles, was angefordert werden könnte, in `permissions` von `app.json` deklarieren.
2. Erst in dem Moment anfragen, in dem es gebraucht wird: `bridge.call("perm.request", { permission, reason })`.
3. Bei jedem Aufruf den passenden Bereich mitgeben, so eng wie möglich.

Das Vokabular (`fs:read`, `fs:write`, `proc:spawn`, `net:fetch`, `audio:capture`, `ui:surface`,
`ui:notify`, `app:manage`, `brain:converse`, `cmd:invoke`, `cmd:advise`, `settings:read`, `log:read`,
`events:subscribe`, `perm:manage`, `data:read`, `connector:manage`, `view:manage`) steht in `specs/app/v0/README.md`.

## Ein eigener Prozess und ein eigener Origin

Heute teilen sich alle App-Frames die eine Seite von endue und ihren einen Prozess. endue wechselt zu
Chromium, wo jede Oberfläche in einem eigenen Prozess läuft (ADR 0140). Am Code der App ändert sich
nichts: Manifest, Import-Map, `@endue-ai/app-sdk`, Bridge und CSP bleiben, wie diese Seite sie beschreibt.

* Jede Oberfläche bekommt einen eigenen Origin auf dem Schema `desk-app-surface`, einen pro Oberfläche statt pro
  App. Eigene Dateien mit relativen URLs laden, nie mit einem fest eingetragenen Host, und was bleiben
  soll, in `state` oder `store.*` ablegen, nicht in `localStorage` oder IndexedDB, die zwei Fenster
  desselben Apps nicht teilen.
* Eine Endlosschleife, ein Speicherleck oder ein Absturz im App kostet nur sein eigenes Fenster. Ein
  Fenster, das eine Weile nicht zu sehen war, kann schlafen und kommt mit dem zurück, was
  `surface.onUnload` behalten hat (ADR 0142).
* WebGPU (`navigator.gpu`) steht auf jedem OS zur Verfügung, sobald die Engine Chromium ist. Heute hat
  WebKitGTK unter Linux keins und macOS braucht Version 26, also vorher prüfen und einen Ersatzweg vorsehen.
* Worker, WebAssembly und `fetch` mit `Range` auf `fs.url`-URLs funktionieren wie bisher (ADR 0048).

## Beiträge

Eine App kann die Standardrichtlinien des Desktops ohne Code ergänzen, in `contributes` von `app.json`
(ADR 0017): Befehle, die die Palette auflistet und Tasten ausführen, Tastenbelegungen, Anzeigeregeln,
die Dateien, die es öffnet, Themes, Einstellungen mit ihren Standardwerten und Profile. Befehle,
Einstellungen und Themes beginnen mit der App-ID.

```json
"contributes": {
  "commands": [{ "id": "example.my-app.new", "title": "New note" }],
  "keys": [{ "key": "Mod+Shift+N", "command": "example.my-app.new" }],
  "display": [{ "match": { "app": "example.my-app" }, "area": "right", "size": { "pixels": 360 } }],
  "files": [{ "pattern": "*.md", "app": "example.my-app" }],
  "settings": { "example.my-app.folder": { "kind": "string", "default": "~/notes" } }
}
```

Beantworten Sie Ihre Befehle mit `ctx.commands.on`, und führen Sie jeden Befehl des Desktops mit
`ctx.commands.run` aus. Beides läuft über das Befehlsregister des Kerns (`cmd.*`); einen Befehl, den Sie
nicht selbst anbieten, auszuführen, braucht eine `cmd:invoke`-Berechtigung, die seine ID abdeckt, etwa
`{ "permission": "cmd:invoke", "ids": ["desk.theme.*"] }`:

```js
defineUiApp({
  mount(ctx) {
    ctx.commands.on("example.my-app.new", async () => "note-1");      // the answer
    ctx.commands.on("desk.files.visit", ({ buffer, path }) => { /* fs.read it, show it */ });
    ctx.commands.on("desk.files.save", ({ buffer, path }) => { /* fs.write it */ });
    document.querySelector("button").onclick = () => ctx.commands.run("desk.theme.toggle");
  },
});
```

Eine App, die Dateien öffnet, beantwortet `desk.files.visit`, `desk.files.save` und
`desk.files.revert` und meldet ungespeicherte Änderungen mit `desk.buffers.update { id, modified: true }`.
Das Theme erreicht Ihren Frame als CSS-Eigenschaften `--desk-*` und als `ctx.theme`. Tastenkombinationen,
die in Ihrem Frame gedrückt werden, erreichen die Tastenbelegung des Desktops, außer Sie rufen
`preventDefault()` auf. Die Standardrichtlinien und was jede entscheidet, stehen in `apps/README.md`.

Ein Befehl oder eine Datei, die Ihre App öffnet, kann eintreffen, bevor die App gelesen hat, was sie
aufbewahrt; eine dann gespeicherte Liste ersetzt die aufbewahrte. Registrieren Sie solche Handler über
`untilRead` aus dem SDK, dann warten sie: `const { commands, read } = untilRead(ctx.commands)`, danach
`await read(() => loadMyNotes())`.

Ein Öffner, der jeweils eine Datei zeigt, kann jede Datei in einem eigenen Fenster öffnen: Geben Sie
seiner ersten Oberfläche `"instances": "per-file"` (ADR 0212). Der Desktop öffnet dann für jede Datei, die
die Person öffnet, ein Fenster, jedes eine eigene Seite auf `<surface>--<n>.<label>`, und schickt jedem
Fenster nur `desk.files.visit`, `desk.files.revert` und `desk.buffers.show` seiner eigenen Datei. Eine
bereits offene Datei zu öffnen holt ihr Fenster nach vorn, und eine Datei, die Ihre Seite selbst öffnet
(`desk.files.open`), bleibt im Fenster dieser Seite. `ctx.instance` benennt das Fenster:
`<app id>@<n>`, oder Ihre App-ID für das erste. Jedes Fenster ruft als Ihr App auf, mit dessen
Berechtigungen, Einstellungen und Befehlen, und behält seinen eigenen `state`. Die Einstellung
`desk.files.window: shared` behält ein Fenster für alle Dateien.

## Befehle für Agenten

Ein Agent von endue AI oder das lokale Gehirn arbeitet auf dem Desktop mit denselben Befehlen, die Menschen
ausführen (ADR 0088). Markieren Sie einen Befehl mit `agent` und sagen Sie, was er tut, was er nimmt und
was er antwortet: Der Kern prüft die Argumente jedes Aufrufs gegen `args`, führt den Befehl in
`cmd.tools` auf und bietet ihn in den Gehirn-Runden des Desktops als Werkzeug an, benannt nach seiner Id
(`example_my-app_notes`):

```json
"commands": [
  {
    "id": "example.my-app.notes",
    "title": "Notes: list",
    "description": "The notes in a folder, newest first: name, path and when each changed.",
    "args": { "type": "object", "properties": { "folder": { "type": "string" } }, "additionalProperties": false },
    "result": { "type": "array", "items": { "type": "object" } },
    "agent": true,
    "readOnly": true
  },
  { "id": "example.my-app.publish", "title": "Notes: publish", "description": "Publish a note to the web.", "agent": true, "irreversible": true }
]
```

`readOnly` sagt, dass der Befehl Daten antwortet und nichts ändert, was die Person behält. Ein Befehl läuft
mit den Berechtigungen Ihres Apps, nicht mit denen des Agenten; markieren Sie deshalb alles als
`irreversible`, was Programme startet, sendet, löscht oder veröffentlicht: Der Aufruf eines Agenten wartet
dann auf die Zustimmung der Person, mit den Argumenten im Blick.
Sagen Sie mit `risk`, was er riskiert: `local` für eine Änderung, die auf dem Desk bleibt und die Ihr App
zurücknehmen kann, sonst `send`, `destructive` oder `runs`. Auf ihrer Standardstufe führt Eris einen
`local`-Befehl ohne Rückfrage aus, und einer ohne `risk` wartet immer (ADR 0464). Verlangen Sie kein Argument, das ein
blanker Aufruf aus der Palette weglässt; prüfen Sie es stattdessen im Handler. Ein zur Laufzeit
registrierter Befehl nimmt dieselben Felder (`description`, `argsSchema`, `resultSchema`, `agent`,
`readOnly`) mit `cmd.register`, und `ctx.commands.tools()` listet die Agenten-Befehle, die Ihre
Berechtigungen abdecken. Die eingebauten Apps git, terminal, docker, calendar und database sind
Beispiele.

Einen Befehl, den Sie als `agent` markieren, führt ein Agent aus, ohne die Person zu fragen, denn die
Installation Ihres Apps war ihr Ja zu dem, was es anbietet (ADR 0268). Ein nicht markierter Befehl
fragt die Person, bevor ein Agent ihn ausführt, und kein Agent führt einen Befehl einer App aus,
das `perm:manage` deklariert (ADR 0367). Ein Handler erhält als zweites Argument, wer ihn aufgerufen
hat, `{ invocationId, caller }`; der Aufrufer eines Agenten beginnt mit `agent:` oder `mcp:`, sodass ein
Befehl einem Agenten verweigern kann, was nur die Person darf.

## Dateien bearbeiten: Bearbeitungsstufen

Eine App, die Dateien öffnet, liest zuerst und bearbeitet später (ADR 0045). Sobald es bearbeitet, hat
jedes Format, das es öffnet, neben seiner Lesestufe eine Bearbeitungsstufe, eine von dreien (ADR 0071):

| Bearbeitungsstufe | Was sie verspricht | Beim Speichern |
| --- | --- | --- |
| `lossless` | Eine unveränderte Datei ergibt beim Speichern dieselben Bytes, und eine Änderung ändert nur die Bytes, die sie ändern muss | Überschreibt die Datei |
| `text` | Der Inhalt bleibt erhalten, die Formatierung vielleicht nicht (Kommentare, Leerraum, Reihenfolge der Schlüssel) | Das erste Speichern jeder Datei fragt: "Save as copy" (die Vorgabe) oder "Overwrite" |
| `read-only` | Es wird nichts gespeichert | Lehnt `desk.files.save` ab |

Nennen Sie die Stufe jedes Formats in Ihrer README (eine Tabelle der Formate mit Lese- und
Bearbeitungsstufe) und auf Ihrer Oberfläche vor der ersten Änderung, mit dem Element `desk-edit-tier` aus
`@endue-ai/ui`. Ein Format, für das Sie keine Stufe nennen, ist `read-only`, ebenso eine Datei, die nicht
in ihrer vollen Lesestufe öffnet. Versprechen Sie weniger, als Sie tun, nie mehr. Die Attribute `label`
und `detail` des Elements nehmen Ihre eigenen Worte auf.

```html
<desk-edit-tier tier="lossless" format="CSV"></desk-edit-tier>   <!-- CSV · Lossless editing -->
```

`lossless` ist ein Versprechen über Bytes, also belegen Sie es mit den zwei Prüfungen aus
`@endue-ai/app-sdk/testing`, über Fixtures, die die Eigenheiten Ihres Formats enthalten: ein BOM,
CRLF- und gemischte Zeilenenden, kein abschließender Zeilenumbruch, Anführungszeichen und Escapes.

```ts
import { assertMinimalEdit, assertRoundTrip } from "@endue-ai/app-sdk/testing";

const model = assertRoundTrip(bytes, parse, serialize); // serialize(parse(bytes)) must be bytes
setCell(model, "B2", "Busan");                           // B2 held "Seoul"
assertMinimalEdit(bytes, serialize(model), { find: "Seoul", bytes: "Busan" });
```

`parse` erhält ein `Uint8Array`; Zeichenketten gelten als UTF-8. Ein Bereich ist `{ offset, length }` in
Bytes der Datei oder `{ find }`, die einzige Stelle, an der diese Bytes vorkommen; `bytes` sagt, was daraus
werden muss, ohne es darf der Bereich zu allem werden. Ein Fehlschlag nennt das erste abweichende Byte mit
Zeile und Spalte, Hex und Text darum herum und die Änderungen außerhalb des Bereichs. Die Prüfungen
importieren nichts, daher kann ein einfacher Node-Test `packages/app-sdk/src/testing/round-trip.ts`
über seinen Pfad importieren.

## Einträge und Ansichten

Was die Apps enthalten, die eine Person verbindet, kommt als Einträge einer einzigen Form auf den
Desktop (`specs/item/v0`, ADR 0032): Termine, Aufgaben, Nachrichten, Notizen und mehr, aus jeder Quelle
gleich. `ctx.data` liest den Index des Desktops mit einer `data:read`-Berechtigung und übergibt den
engsten Geltungsbereich, den eine Abfrage braucht; `ctx.views` liest und speichert die Ansichten der
Person mit `view:manage`:

```js
const { items } = await ctx.data.query({
  kinds: ["task"],
  where: [{ field: "due", op: "lt", value: "2026-10-31T00:00:00+09:00" }],
});
const stop = await ctx.data.subscribe({ kinds: ["task"] }, (changes) => redraw(changes));
await ctx.commands.run("desk.views.open", { id: "desk.today" });
```

Eine Ansicht ist Daten, kein Code (`specs/view/v0`): das eingebaute `desk.views` zeichnet sie mit den
Elementen von `@endue-ai/ui` (`desk-list`, `desk-table`, `desk-agenda`, `desk-stat`, `desk-markdown`,
`desk-card`), und ihre Vorlagen kennen die Uhr (`{today}`, `{tomorrow}`). Ihre Seite kann dieselben
Elemente importieren (`"@endue-ai/ui": "/_desk/ui.js"` in ihrer Import-Map), sobald die App sie
ausliefert; der Testserver der Laufzeit tut es schon.

### Universelle Ansichten

Eine universelle Ansicht (`specs/view/v0/universal.schema.json`, ADR 0087) zeigt Einträge aus jeder Quelle,
die ein und dasselbe YAML-Format liefert, das universelle Datenformat, als Zeitleiste, Kalender, Kanban,
Liste, Text, Chat oder Lauf eines Agenten. Halten Sie die Ansicht als Daten und öffnen Sie sie mit
`ctx.universal`. Ihre Quelle können eingebettete Daten sein, eine Datei im Ordner Ihres Apps (`asset`,
ohne Berechtigung), eine URL (`net:fetch`), eine Datei auf dem Desktop (`fs:read`), der Befehl eines anderen
Apps oder die Einträge des Desktops, und die Ansicht bleibt dieselbe:

```js
const board = ctx.universal.open(document.getElementById("root"), {
  type: "kanban",
  types: ["kanban", "list", "timeline", "calendar"],
  source: { asset: "data/board.yaml" },
  map: { group: "column", start: "due" },
  move: { command: "example.board.move", args: { id: "{id}", to: "{move.to}" } },
});
```

`<desk-universal-view>` aus `@endue-ai/ui` zeichnet sie; `ctx.universal.load(source)` und
`ctx.universal.parse(text)` liefern das Dokument selbst. Ohne eigene App öffnet der Befehl
`desk.universal.open` eine. Das kleinste Beispiel ist `examples/app-hello-universal`.

Eine View-App (`kind: view`) hat keinen Code, und der Desk zeichnet ihre Ansichten mit den
Berechtigungen der View-App selbst, nicht mit denen der App, die sie zeichnet (ADR 0948). Deklarieren
Sie in `permissions`, was ihre Ansichten lesen und ausführen: `data:read` der Arten, die ihre Quellen
lesen, `cmd:invoke` der Befehle, die ihre Aktionen ausführen, `fs:read` oder `net:fetch` für eine
Datei- oder URL-Quelle. `examples/app-hello-view` deklariert das `data:read` der Notizen, die es
auflistet.

## Drag and Drop zwischen Apps

Apps ziehen einander *endue-Daten* über `ctx.dnd` zu (ADR 0119). Der Desktop vermittelt jedes Ziehen.
Er zeichnet das Ziehbild über allen Frames und bietet das Ziehen dem Frame unter dem Zeiger an. Die
Einträge gibt er nur dem Frame, auf dem sie landen.

| Typ | Eintrag |
| --- | --- |
| `desk/paths` | `{ paths: [{ path, kind? }] }`: absolute Bridge-Pfade; `kind` ist `file` oder `folder`, wenn die Quelle es weiß |
| `desk/text` | `{ text }` |
| `desk/uri` | `{ uri, title? }` |
| `desk/json` | `{ kind, value }`, angeboten als Typ `desk/json:<kind>`, zum Beispiel `desk/json:db/rows` |
| `text/plain` | `{ text }`: der Ersatz, den der Desktop ergänzt, wenn ein Ziehen keinen anbietet |

```js
// Eine Quelle: Eine Zeile zieht erst, wenn der Zeiger DRAG_THRESHOLD überschritten hat, also bleibt ein Klick ein Klick.
ctx.dnd.draggable(list, {
  item: (target) => {
    const row = target.closest("li");
    return row && { items: [{ type: "desk/paths", paths: [{ path: row.dataset.path, kind: "file" }] }] };
  },
});

// Ein Ziel: Es nennt die Typen, die es annimmt, bekommt nur diese und antwortet mit dem ausgeführten Effekt.
ctx.dnd.onDrop(document, async (drop) => {
  for (const { path } of drop.paths ?? []) await open(path);
  return "link";
}, { accept: ["desk/paths", "text/plain"] });
```

* `startDrag({ items, effectAllowed, image })` startet ein Ziehen aus Ihrer eigenen Zeigerbehandlung
  und löst mit `{ effect, to }` auf, sobald es endet.
* Solange ein Ziehen über Ihrem Ziel schwebt, trägt das Element, auf dem es landen würde,
  `data-desk-drop="copy|move|link"` für Ihr CSS.
* `options.at(element)` wählt dieses Element, `options.effect(over)` den Effekt. Standardmäßig
  kopiert Alt, Mod verschiebt und beide zusammen verknüpfen.
* Ein Frame, der keinen der Typen eines Ziehens annimmt, erfährt nie davon.
* Aus dem Betriebssystem gezogene Dateien kommen als `desk/paths` von `os`, mit Kopieren und
  Verknüpfen erlaubt.

Ein Ablegen übergibt Pfade und Daten, keinen Zugriff. Lesen Sie einen abgelegten Pfad mit `fs.read`
unter Ihren eigenen Berechtigungen, und fragen Sie mit `perm.request`, wenn sie ihn nicht abdecken.

Zum Testen nutzen Sie `host.dnd` aus `createTestHost`:

* `host.dnd.drop({ items, over })` bietet Ihren Zielen Einträge an wie der Desktop und löst mit dem
  Effekt auf.
* `host.dnd.release()` legt Ihr eigenes Ziehen auf Ihnen selbst ab.
* `host.dnd.drags` listet die Ziehvorgänge, die Sie gestartet haben.

## Testen

`@endue-ai/app-sdk/testing` führt die App ohne Browser gegen eine simulierte Bridge aus:

```ts
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";

const host = createTestHost({ appId: "example.my-app", handlers: { "perm.query": () => ({ grants: [] }) } });
await defineUiApp(myApp, host.transport);
await host.settle();
// host.calls, host.state, host.emit(event), host.upsert(item)
```

Vor der Veröffentlichung muss `endue app validate <folder>` erfolgreich durchlaufen; die CI führt den Befehl
für jeden Ordner in `apps/` und `examples/` aus.

## Native Apps

Eine native App (Art `native`) ist ein eigenes Programm in einer beliebigen Sprache, das endue als
eigenen Prozess startet (ADR 0154). Es zeichnet sein Fenster mit der GPU-API Ihrer Wahl in eine
Textur, die es mit dem Desktop teilt, und ruft dieselbe Bridge auf wie eine UI-App. Der
Compositor des Desktops zeichnet sein Fenster wie jedes andere (ADR 0156); `just example app-native-wgpu`
baut das Beispiel und führt es in einem Desktop aus.

```json
{
  "id": "example.my-native",
  "version": "0.1.0",
  "kind": "native",
  "native": {
    "binaries": {
      "macos-aarch64": "bin/macos-aarch64/my-native",
      "linux-x86_64": "bin/linux-x86_64/my-native"
    },
    "args": [],
    "graceMs": 2000
  },
  "permissions": [{ "permission": "ui:notify" }],
  "surfaces": [{ "id": "main", "title": "My native app", "placement": "center" }]
}
```

* `native.binaries` nennt für jedes `<os>-<arch>`, benannt wie in Rust (`macos-aarch64`,
  `linux-x86_64`, `windows-x86_64`, ...), das Programm im Ordner. Ein Desktop ohne Programm für seine
  eigene Plattform lädt die App nicht, und seine App-Liste sagt, warum. Ein `entry` gibt es
  nicht.
* **Start.** Der Desktop startet das Programm im Ordner der App, wenn sich sein Fenster öffnet oder
  aufwacht. Seine Umgebung nennt zwei Verbindungen, die der Desktop dafür angelegt hat: `DESK_SURFACE_FD`
  für das Surface-Protokoll (`specs/surface/v0`) und `DESK_BRIDGE_FD` für die Bridge im Format von
  `desk.sock`; unter macOS außerdem `DESK_SURFACE_MACH_SERVICE`, wohin die Mach-Rechte seiner
  IOSurfaces gehen.
* **Frames.** Der Desktop sendet `create` mit der Größe in logischen Pixeln und der Skalierung des
  Bildschirms. Die App antwortet mit `desk:hello`, zeichnet in eine IOSurface (macOS), meldet jeden
  Frame mit `attach` samt dem, was sich geändert hat, und zeichnet erneut, sobald der Desktop das
  `release` dieses Frames gesendet hat. `resize`, `show` und `hide`, `pace`, Zeiger und Tasten kommen
  in den Koordinaten des Fensters an.
* **Fokus.** Tab bewegt sich durch eine App wie durch eine Webseite. Erreicht Tab oder Umschalt+Tab
  sein Fenster, sendet der Desktop `focus.enter` mit `edge: first` oder `last`. Verlässt Tab den ersten
  oder letzten Teil der App, sendet die App `focus.leave` mit diesem Rand, und die Tasten gehen
  an den Desktop zurück. In Rust hält `native::focus::FocusOrder` die Teile in Tab-Reihenfolge, und
  `App::leave_focus` sendet es.
* **Die Bridge.** Jeder Aufruf wird wie bei jeder App gegen die Berechtigungen des Manifests und
  die Freigaben der Person geprüft. Der Desktop erkennt die App an der Verbindung, die er ihm gegeben
  hat, nie an dem, was es von sich behauptet.
* **Hänger, Abstürze und Ruhe.** Beantworten Sie jedes `desk:ping` mit einem `desk:pong` aus der
  Schleife, die zeichnet: Eine App, die 5 Sekunden schweigt, zeigt Reagiert nicht, mit Warten und
  Beenden. Ein Prozess, der endet, während sein Fenster aktiv ist, ist abgestürzt: Das Fenster sagt es
  und lädt einmal neu. `sleep` (das Fenster hat das Budget der aktiven Oberflächen verlassen) bittet
  es, seinen Zustand zu behalten (`desk:state` oder eine Antwort auf `ui.surface.state`) und sich zu
  beenden; `wake` startet es neu, und sein `desk:init` gibt ihm den Zustand zurück. Ein Prozess, der
  `graceMs` nach der Aufforderung noch läuft, wird vom Desktop beendet.
* **Keine Sandbox.** Eine native App läuft als die Person, mit ihren Dateien und ihrem Netzwerk;
  geprüft werden nur seine Bridge-Aufrufe. Installieren Sie nur native Apps, denen Sie vertrauen.

In Rust übernimmt `desk-surface` mit dem Feature `native-wgpu` das Protokoll:
`native::app::App` verbindet sich, hört den Desktop (und beantwortet seine Pings) und sendet
Frames, `native::bridge::Bridge::call` ruft die Bridge auf, und `native::iosurface::SharedTexture` ist
eine IOSurface als wgpu-Textur. `examples/app-native-wgpu` ist ein vollständiges App: eine
wgpu-Szene, ein Bridge-Aufruf (`settings.get` der eigenen Einstellung) und sein Zustand, der eine
Ruhepause übersteht. Frames eines nativen Apps erreichen den Desktop heute unter macOS; Linux
(DMA-BUF) und Windows (gemeinsame D3D11-Handles) folgen (#61).

## Ein Theme erstellen

Ein Theme ist eine App vom Kind `theme`: die Werte des Designsystems und die Schrift- und Bilddateien,
die sie nennen, ohne Code, und deshalb fragt es nach keiner Berechtigung (ADR 0056, ADR 0057). Beginnen
Sie mit der Vorlage oder dem Beispiel:

```bash
pnpm --filter @endue-ai/create-app build                       # once
node packages/create-app/dist/create-app.js ../my-theme --kind theme
DESK_DEV_APPS=$PWD/../my-theme just dev
cargo run -p desk-cli -- theme apply local.my-theme
```

Sobald das Paket veröffentlicht ist, heißt das `pnpm create @endue-ai/app my-theme --kind theme`. Die
Vorlage hat jede Rollenfarbe für beide Schemes, jede andere Ebene auf ihrem Standardwert und eine README,
die sagt, was jeder Wert färbt; `examples/app-hello-theme` ist das kleinste Theme mit einer Schrift und
einem Hintergrund. Ein installiertes Theme ist noch nicht angewendet: Die Einstellung `desk.theme.active`
nennt das gültige, gewählt im Theme-Studio (die Paletten-Schaltfläche oben rechts oder Themes in der
Befehlspalette), mit `desk.theme.use` oder mit `endue theme apply`.

Auch das Studio erstellt Themes: „Tune a copy“ (oder `desk.theme.edit`) öffnet seinen Editor mit einer
Kopie des gewählten Themes, „New theme“ mit dem endue-Theme. Jede Ebene hat ihre Bedienelemente, Schriften,
Hintergrundbilder und Papier eingeschlossen (eine Seite auf dem Papier mit ihrem Text, und „Use Ink's
paper“ nimmt die Ebene wieder heraus); der ganze Desktop zeigt den Entwurf, während er sich ändert, die
Korrekturen der Prüfung stehen unter der Palette, und Save behält ihn als Ihr eigenes Theme (`local.<name>`).
Ein Ordner ist der Weg, ein Theme in einem Repository zu halten, zu testen und zu veröffentlichen.

### Der Block

`app.json` hat das Kind `theme` und einen `theme`-Block (`specs/app/v0/theme.schema.json`) und
kein `entry`, keine `permissions`, `surfaces`, `contributes` und kein `autoload`:

```json
{
  "id": "example.dusk",
  "name": "Dusk",
  "version": "0.1.0",
  "kind": "theme",
  "theme": {
    "license": "Apache-2.0 AND OFL-1.1",
    "type": {
      "sans": "\"Space Grotesk\", system-ui, sans-serif",
      "fonts": [{ "family": "Space Grotesk", "src": "fonts/space-grotesk.woff2", "weight": "300 700" }]
    },
    "shape": { "radius": "round" },
    "dark": {
      "colors": { "background": "#1a1412", "text": "#f6ede6", "primary": "#ff9a62", "primaryForeground": "#2a1206" },
      "backdrop": { "gradient": ["#2e1c15", "#1a1412"], "glow": "rgba(255, 140, 80, 0.12)" }
    }
  }
}
```

`author`, `license` (ein SPDX-Ausdruck für das Theme und seine Dateien), `tags`, `preview` (bis zu fünf
Farben für seine Karte in der Galerie) und `origin` (der Satz, der es beschrieben hat, und das Theme, von
dem es ausging) beschreiben es. `light` und `dark` enthalten je ein Scheme. Ein Theme braucht eines davon;
für das andere springt das eigene Theme des Desktops ein.

### Ebenen und Voreinstellungen

Sieben Ebenen, jede mit einem Standardwert, sodass schon eine Palette allein ein Theme ist:

| Ebene | Schlüssel | Werte |
| --- | --- | --- |
| Palette | `<scheme>.colors` | Token-Name (camelCase) auf eine CSS-Farbe: die Rollen aus `docs/design-system.md`, die Tokens der Shell und von Eris. Eine fehlende Rolle behält die des Desktops |
| Material | `<scheme>.material` | `opacity` 0,6–1, `blur` 0–24 px, `noise` 0–0,15, `border` 0–2 px, `shadow` none, soft oder strong |
| Typografie | `type` | Schriftstapel `sans` und `mono`, `scale` 0,85–1,25, `tracking` −0,02–0,05 em, `fonts` |
| Form | `shape` | `radius` none, subtle, soft oder round; `density` compact, comfortable oder spacious |
| Bewegung | `motion` | `personality` snappy, smooth oder calm |
| Hintergrund | `<scheme>.backdrop` | Eine `color`, ein `gradient` aus zwei bis vier Farben in einem `angle` oder ein `image` mit `fit` cover oder tile; ein `glow` |
| Papier | `<scheme>.paper` | Die Seite, auf der das Dokument einer Person liegt (Dokumente, Folien, Tabellen, Reader): `surface`, `text`, `textMuted` und `border`. Fehlt es, Inks Papier in beiden Schemes |

`<scheme>.terminal.ansi` gibt dem Terminal seine sechzehn Farben, `<scheme>.contrast` die Änderungen der
Palette bei hohem Kontrast. Rundung, Dichte, Bewegung, Textskala und Schatten sind Voreinstellungen: Die
Laufzeit macht aus jedem Namen Tokens (`docs/design-system.md`, „Choosing a theme“), sodass ein Theme
weiter funktioniert, wenn der Desktop sie neu abstimmt. Zahlen sind begrenzt und Werte enthalten kein `url()`,
sodass jedes gültige Theme benutzbar bleibt.

### Die Kontrastprüfung

Der Desktop prüft jedes Theme, das er anwendet (`@endue-ai/ui/theme`): Text erreicht 4,5:1 auf seinem
Grund, Rahmen und Flächen 3:1, bei hohem Kontrast 7:1 und 4,5:1. Ein Vordergrund, der das verfehlt,
ändert nur seine OKLCH-Helligkeit, gerade so weit, dass er das Verhältnis erreicht; ein Grund ändert sich
nie. Ohne `contrast`-Palette wird der hohe Kontrast eines Themes auf dieselbe Weise aus seinen eigenen
Farben abgeleitet. Prüfen Sie Ihre Paare in beiden Schemes, damit die Prüfung nichts zu korrigieren hat.

Zwei Rollen kamen später hinzu, und jedes Theme beantwortet sie. Der Aufmerksamkeitsstatus
(`statusAttention`, `statusAttentionSoft`, `statusAttentionText`) markiert Arbeit, die auf die Person
wartet: ein eigener Status, nie ein Fehler, geben Sie ihm also einen Farbton fern von dem von `danger`;
sein Text erreicht 4,5:1 auf der Karte, der Seite und seiner zarten Fläche. Papier ist Inks, es sei denn,
das Theme meint ein eigenes Papier: Dann setzen Sie `paper` in jedem Scheme, meist in beiden gleich,
damit ein Dokument Papier bleibt, wenn der Desktop dunkel wird, mit `text` und `textMuted` bei 4,5:1 auf
`surface`. Unter den eingebauten Themes haben Paper & Ink und Amber CRT ihr eigenes Papier; die anderen
behalten Inks.

### Dateien und Grenzen

Schriften sind `.woff2`-Dateien, Bilder `.png`, `.jpg` oder `.webp` (kein SVG, das Skript enthalten
kann), im Ordner: je 2 MiB und zusammen 8 MiB. Nennen Sie die Lizenz einer Schrift in `license` und legen
Sie ihre Lizenzdatei daneben; die eingebauten Themes führen `fonts/OFL.txt` und eine `fonts/SOURCE.md` mit
Herkunft und Prüfsummen. Der Desktop lädt die Schriften eines Themes als `FontFace` in der Shell und in jedem
App-Frame; den Hintergrund zeichnet nur die Shell.

### Ein Theme testen

```bash
cargo run -p desk-cli -- app validate ../my-theme
cargo run -p desk-cli -- app test ../my-theme
```

`endue app validate` prüft den Block gegen das Schema und die Dateien gegen ihre Grenzen.
`endue app test` führt die `tests/theme.test.ts` der Vorlage mit vitest auf dem Test-Host des SDK aus:
Sie kompiliert beide Schemes mit `compileTheme` und prüft sie mit `gate` über der endue-Palette, wie der
Desktop es vor dem Anwenden eines Themes tut, und schlägt mit jeder Korrektur fehl, die die Prüfung vornehmen
würde.

### Als `.desk-theme` teilen

```bash
cargo run -p desk-cli -- theme export local.my-theme     # local.my-theme.desk-theme in Downloads
cargo run -p desk-cli -- theme import ~/Downloads/dusk.desk-theme
```

Eine `.desk-theme` ist eine einzige JSON-Datei: `format` `desk-theme/1`, die `app.json` des Themes als
`manifest` und die Dateien, die sein Block nennt, in `files`, base64, höchstens 16 MiB (ADR 0058). Beim
Import wird sie als Theme-App geprüft und im Theme-Ordner der Person installiert, wo eine id außerhalb
von `local.` und `market.` zu `local.<ihr Name>` wird; `endue theme list` zeigt sie, `endue theme remove`
löscht sie. Export und Import im Studio tun dasselbe, und das Studio nimmt eine darauf gezogene
`.desk-theme` an.

### Der Marktplatz

Der Market-Tab des Studios listet die Themes der Marktplätze, die die Einstellung `desk.theme.markets`
mit der https-URL ihres Index nennt (ADR 0060). Voreingestellt ist `market/themes/index.json` dieses
Repositorys auf `main`, gelesen von
`https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json`. Den Index eines anderen
Marktplatzes fügen Sie in `init.yaml` dahinter an; listen zwei Marktplätze dieselbe id, gilt der erste:

```yaml
settings:
  desk.theme.markets:
    - https://raw.githubusercontent.com/endue-ai/endue/main/market/themes/index.json
    - https://themes.example.com/index.json
```

Jede Karte zeigt die Vorschaufarben eines Themes, seinen Namen, Autor und seine Lizenz und wie es auf
diesem Desktop steht: Available, Installed, Update available oder Edited. Preview lädt die `.desk-theme`
herunter, prüft ihre sha256 und zeigt sie auf dem ganzen Desktop, ohne sie zu installieren. Install holt
sie über `theme.import` mit ihrer URL und sha256 herein, unter ihrer id in `market.`, und Apply setzt sie
in Kraft. Ein Update ersetzt ein Theme vom Marktplatz nur, solange Sie es nicht geändert haben; ein
Theme, das Sie geändert haben, bleibt Ihres.

Um diesem Marktplatz ein Theme anzubieten, eröffnen Sie ein Issue und hängen sein Bündel an (Schritt 1). Das
Team fügt es mit seinem Indexeintrag zu `market/themes/` hinzu (Schritte 2 und 3):

1. Exportieren Sie das Theme (`endue theme export <id> <file>` oder Export im Studio) mit einer id in
   `market.`, einer Version, `theme.author` und `theme.license`: einem SPDX-Ausdruck, der auch seine
   Schriften und Bilder abdeckt.
2. Legen Sie die Datei als `<name>.desk-theme` in `market/themes/` und tragen Sie sie in `index.json`
   ein (`specs/app/v0/theme-index.schema.json`): `id`, `name`, `version`, `description`, `author`,
   `license`, `tags`, bis zu fünf `preview`-Farben, `url` (der Dateiname), `sha256` und `size`.
3. Führen Sie `node scripts/theme-market.mjs` aus. Die Marktplatzprüfung, Teil von `just check`, lehnt
   einen falschen Hash oder eine falsche Größe, eine fehlende Lizenz, eine doppelte id und ein Bündel ab,
   das kein gültiges Theme-App ist; ein Test schickt jedes Theme des Marktplatzes in beiden Schemes
   durch die Kontrastprüfung.

Ein Update ist eine neue Version mit ihrem neuen Bündel, ihrer sha256 und Größe. `market/themes/README.md`
beschreibt dieselben Schritte.
