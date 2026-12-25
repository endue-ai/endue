> Dies ist eine Übersetzung. Bei Abweichungen ist die [englische Fassung](../../../README.md) maßgeblich.

<h1 align="center">
  <a href="https://endue.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../../brand/endue/endue-original-dark-color-lockup.svg">
      <img src="../../../brand/endue/endue-original-light-color-lockup.svg" alt="endue" width="300">
    </picture>
  </a>
</h1>

<div align="center">

**UI Less is Ultimate UI.**

Der Open-Source-Desktop, auf dem Eris, die Sekretärin, die dort lebt, den ganzen Rechner steuert, die Apps baut, um die Sie bitten, und Ihre Agenten führt, alles auf einem Canvas.

[Website](https://endue.ai) · [Download](#install) · [Die ersten fünf Minuten](#your-first-five-minutes) ·
[Eine App bauen](apps/authoring.md) · [Roadmap](../../../docs/roadmap.md)

[![Release](https://img.shields.io/github/v/release/endue-ai/endue?label=release)](https://github.com/endue-ai/endue/releases/latest)
[![Lizenz: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](../../../LICENSE)
![Plattform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)

<a href="#install"><img src="../../../docs/media/readme/hero.gif" alt="Eine Zeile an Eris: Sie stellt die Lautstärke auf 30 %, schaltet „Nicht stören“ ein, tritt dem Zoom-Termin um 10:30 bei und schaltet den Desktop in den hellen Modus, jeden Schritt auf ihrer Karte, und sagt dann, was sie getan hat" width="49%"></a> <img src="../../../docs/media/readme/relay.gif" alt="Ein Satz an Eris gibt drei Agenten gleichzeitig Arbeit: Ihre Lichtfäden laufen zu Claude Code und Codex, deren Antworten laufen zu ihr zurück, der Staffelstab beider wartet kurz bei ihr und geht dann an Miso, der die Release Notes schreibt, und sie fasst alles zusammen" width="49%">

</div>

endue ist eine Desktop-App, die ein ganzes Betriebssystem ist. Ein Terminal, ein Browser, Git, Datenbanken, Dokumente und Ihre Agenten öffnen sich als Fenster auf einem Canvas, und Eris, die Sekretärin, die dort lebt, erledigt, worum Sie bitten, über all das hinweg und über den Rechner selbst: seine Einstellungen, seine anderen Apps und deren Fenster. Bitten Sie um ein Werkzeug, baut sie es als App. Geben Sie ihr eine Aufgabe, teilt sie sie zwischen Claude Code, Codex und Ihren endue-Agenten auf und hält sie im Takt. Jeder Bildschirm ist eine App, die Sie im laufenden Betrieb umgestalten, neu schreiben oder entfernen können. Der Code steht unter Apache-2.0, es gibt keine Telemetrie, und alles funktioniert ohne Konto.

> [!NOTE]
> endue ist jung und ändert sich schnell. Ab 0.5.0 ist die macOS-App für Apple-Chips signiert und
> notarisiert und aktualisiert sich selbst. Desktop-Pakete für Windows und Linux sind noch nicht veröffentlicht; unter Linux
> gibt es das Kommandozeilenwerkzeug.

## Was Eris tut

Drücken Sie `Enter` auf dem Desktop und tippen Sie, oder sagen Sie „Hey Eris“. Sie antwortet mit den eigenen Befehlen des Desktops, zeigt jeden Schritt auf einer Karte neben sich, während sie ihn geht, und sagt, was sie getan hat. Sie läuft auf einem Modell auf diesem Rechner, auf einem OpenAI-kompatiblen Server, den Sie angeben, auf einem Agentenprogramm, das Sie schon haben, oder nach der Anmeldung auf endue AI.

### Sie steuert den ganzen Rechner

Ein Satz erreicht alles, was der Rechner kann, nicht nur den Desktop:

- **Einstellungen.** Lautstärke, Tonausgabe und -eingabe, Helligkeit, hell oder dunkel, Night Shift und True Tone, „Nicht stören“, WLAN und Bluetooth, Tastaturbeleuchtung, Stromsparmodus, wach halten, Bildschirm sperren und Ruhezustand.
- **Andere Apps.** Sie öffnet eine App oder ein Dokument, wechselt dorthin, tut, was die Menüs anbieten, verschiebt, vergrößert und schließt die Fenster, blendet die App aus oder beendet sie. Die Fenster Ihres Macs können als Live-Karten auf dem Canvas liegen; ein Klick holt das echte Fenster.
- **Ihre eigenen Werkzeuge.** Sie startet Ihre Kurzbefehle beim Namen, liest Mail, Notizen, Erinnerungen, Kalender und Safari-Seiten und schreibt eine Notiz, einen Entwurf oder einen Termin, sobald Sie die Karte bestätigen.
- **Der Bildschirm.** Sie schaut hin, findet ein Bedienelement und zeigt darauf, und sie kann in einem Fenster hinter Ihrem klicken und tippen, ohne Ihnen Zeiger oder Tastatur zu nehmen. Sobald Sie Maus oder Tastatur berühren, wartet sie.

Was sie tut, hat eine Stufe: Sie fragt vor allem, was zählt, ein Satz oder ein Kurzbefehl („stop everything“) hält alles an, und Widerrufen nimmt eine ganze Bitte in einem Schritt zurück. Unter macOS laufen Programme, die ein Agent startet, beschränkt auf die Ordner und Hosts, die ihnen gewährt wurden.

<img src="../../../docs/media/readme/mac.gif" alt="Vier Fenster des Macs selbst, Safari, Mail, Kalender und Musik, liegen als Live-Bilder auf dem Desktop und werden nebeneinander geordnet; ein Satz an Eris, und sie liest die Mail von Northwind, trägt den Anruf in den Kalender des Macs ein, wo er erscheint, und startet Focus Mix mit einem Kurzbefehl" width="100%">

### Sie ist über jeder App da

Hinter einer anderen App bleibt Eris in einer kleinen Insel am oberen Bildschirmrand. Eingeklappt in der Menüleiste sagt
sie, woran sie gerade ist. Unter dem Zeiger öffnet sie sich und zeigt, was Eris und Ihre Agenten tun. Mit `Option+Enter`
schreiben Sie ihr aus jeder App, die dabei vorn bleibt; sie antwortet dort, und was sie Sie fragen muss, erlauben oder
verweigern Sie ebenfalls dort.

<img src="../../media/readme/island.png" alt="Eris' Insel am oberen Bildschirmrand in drei Momenten: eingeklappt in der Menüleiste, während sie auf Codex wartet; unter dem Zeiger geöffnet, mit dem, was sie und zwei Agenten gerade tun, einer Type-Taste und dem Mikrofon; und mit der Frage, ob eine Aktion erlaubt ist" width="100%">

### Um eine App bitten, eine App bekommen

„Bau mir eine App für meine Leseliste“ endet in einer App, in Sekunden und mit jedem Gehirn, auch dem kleinsten lokalen Modell. Sie beginnt mit einer Checkliste, Notizen, einem Zähler, einem Timer, einer Tabelle oder einem Diagramm oder schreibt die Seite selbst, öffnet sie in einem Fenster und legt sie in den Launcher; die App behält ihre Daten und ist nach einem Neustart noch da. Widerrufen nimmt sie wieder weg. Ein Diagramm oder eine Seite, die sie Ihnen nur zeigen will, ist eine Skizze und bleibt eine Woche, wenn Sie sie nicht behalten. Was sie baut, ist eine App wie die eingebauten: Öffnen Sie sie, gestalten Sie sie um oder bitten Sie Eris, sie zu ändern.

<img src="../../../docs/media/readme/make.gif" alt="Eris liest die Notiz Reading, baut aus den vier Büchern darin eine App Reading list und öffnet sie in einem Fenster neben der Notiz, wo zwei Bücher abgehakt werden" width="100%">

### Ein Desktop für alle Ihre Agenten

Claude Code, Codex und Ihre endue-Agenten arbeiten neben ihr. Geben Sie Eris eine Aufgabe, und sie teilt sie in Teile, die gleichzeitig laufen, gibt jeden Teil dem Agenten, dessen Sitzung die Arbeit schon hält, oder dem, der am besten passt, oder dem mit dem meisten verbleibenden Limit, und sagt, aus welchem Grund. Jeder Agent schwebt als eigenes Gesicht an einem Faden zu ihr auf dem Desktop; die Arbeit geht als Staffelstab von einem Agenten zum nächsten, und sie hält ihn, bis Sie zustimmen, wenn er Sie braucht. Das Aufgabenpanel zählt, was erledigt ist, und die **Arbeitskarte** zeichnet Ihre eigenen Fenster und jede Arbeit von Eris als Inseln: Ein Klick bringt Sie hin.

<img src="../../../docs/media/readme/agents.gif" alt="Die Sitzungen von Claude Code und Codex sind auf dem Desktop offen; ein Satz an Eris teilt die Arbeit auf: Claude Code behebt den instabilen Test, Codex aktualisiert die API-Dokumentation und der endue-Agent Miso wartet, bis er an der Reihe ist, und schreibt dann die Release Notes; jeder schwebt an einem Faden zu ihr, und ihre Aufgabenliste zeigt, wer arbeitet und wer wartet, bis alle drei fertig sind" width="100%">

### Sie erinnert sich und lernt

Sie bewahrt ihr Gedächtnis auf diesem Rechner auf, und Sie können alles davon lesen und löschen. Zeigen Sie ihr eine Aufgabe einmal, und sie behält sie als Fähigkeit; geben Sie einer Folge von Schritten eine Wendung, und sie lernt sie. Mit eingeschaltetem Bildschirmgedächtnis findet sie, wo Sie etwas gesehen haben. Jede Besorgung hinterlässt eine kurze Wiederholung zum Ansehen, eine Woche lang, und Live-Untertitel in Ihrer Sprache begleiten einen Anruf oder ein Video. Sie eröffnet den Tag mit einem Briefing, schließt ihn mit einer Zusammenfassung und bringt Sie auf den neuesten Stand, wenn Sie zurückkommen.

## Der Desktop um sie herum

### Ein Canvas, über den Sie schwenken, keine Bildschirme, zwischen denen Sie wechseln

Der Desktop ist ein einziger breiter Canvas. Fenster bleiben, wo Sie sie hinlegen, und Sie bewegen sich über
sie hinweg: Scrollen Sie, oder halten Sie Shift gedrückt und ziehen Sie, um zu schwenken, und die Karte in
der Ecke zeigt, wo Sie sind. Ziehen Sie ein Fenster an einen Rand für den halben Bildschirm oder in eine
Ecke für ein Viertel, fächern Sie alles auf, um eines auszuwählen, führen Sie getrennte Desktops für
getrennte Arbeit, und holen Sie jedes Fenster in ein eigenes Fenster des Betriebssystems heraus und docken
Sie es danach wieder an. Die Fenster, die ihre Arbeit öffnet, sammeln sich auf einer Insel neben Ihren, sodass Ihre die Tastatur behalten.

<img src="../../../docs/media/readme/canvas.gif" alt="Der Canvas schwenkt zu weiteren Fenstern und zurück, während die Karte folgt, ein an den linken Rand gezogenes Fenster nimmt den halben Bildschirm ein, ein anderes, in eine Ecke gezogen, ein Viertel, und die Fenster fächern sich auf, um eines auszuwählen" width="100%">

### Gestalten Sie jede Ansicht und jede App, bis die UI verschwindet

Nichts auf dem Bildschirm ist fest vorgegeben. Wechseln Sie das Theme und das Designsystem, belegen Sie
Tasten neu oder legen Sie Ihren eigenen Stil und Ihr eigenes Skript auf die Seite jeder App, selbst oder
indem Sie es Eris sagen („mach den Text der Notizen größer“). Ansichten sind Daten, Themes sind Werte ohne
Code, und eine eingebaute Funktion ist eine App im selben Ordnerformat wie Ihre eigenen: Ersetzen Sie sie
oder schalten Sie sie ab. Profile speichern eine Zusammenstellung aus Apps, Einstellungen und einer
Anordnung und lassen sich in einem Schritt wechseln.

### Bereits enthalten

Ein Terminal, ein Browser, ein Dateimanager, Notizen und Git Studio; Betrachter für Tabellenkalkulationen, Dokumente, Folien, PDFs, E-Books,
Bilder, Videos, Archive und strukturierte Daten; ein Kalender, Mail und eine gemeinsame Oberfläche für alle
Chat-Dienste; Ports, Traffic und Usage für das, was Ihre Agenten und Programme tun. Docker Studio, API Studio, ein
Datenbank-Client, Image Studio, ein Client für Sprachmodelle auf diesem Rechner und weitere kommen aus dem Markt:
Bitten Sie um das, was eine davon tut, und der Desktop bietet sie an. Jedes davon ist eine App in
[`apps/`](../../../apps/README.md). Um ein eigenes zu schreiben, kopieren Sie das kleinste aus
[`examples/`](../../../examples/README.md) und führen Sie `just dev` aus: Das Speichern einer Datei lädt
nur diese App neu.

<a id="your-first-five-minutes"></a>

## Ihre ersten fünf Minuten

1. **Installieren Sie endue** aus dem [neuesten Release](https://github.com/endue-ai/endue/releases/latest)
   und öffnen Sie es (die Einzelheiten stehen unter [Installieren](#install)).
2. **Lernen Sie Eris kennen.** Der erste Start stellt sie vor und fragt nach dem Mikrofon (**Not now** ist
   in Ordnung) und nach einer endue ID (**Skip for now** ist in Ordnung: Nichts braucht ein Konto).
3. **Öffnen Sie etwas.** Drücken Sie `Mod+Alt+L` (`Mod` ist unter macOS `Cmd`), tippen Sie `term` und
   drücken Sie Enter. Machen Sie dasselbe mit `notes`. `Mod+K` durchsucht Apps, Befehle, Dokumente und
   Dateien in einer Liste.
4. **Bewegen Sie sich.** Scrollen Sie, oder halten Sie Shift gedrückt und ziehen Sie, um den Canvas zu
   schwenken. Ziehen Sie den Titel eines Fensters an den linken Rand, um ihm den halben Bildschirm zu geben.
5. **Fragen Sie.** Drücken Sie `Enter` auf dem Desktop und tippen Sie einen Satz: „mach leiser“, „leg Safari auf
   die linke Hälfte“, „bau mir eine App für meine Einkäufe“. Tippen Sie `tile`, um die Fenster anzuordnen.
6. **Machen Sie es sich zu eigen.** Tippen Sie `theme studio` in das Eingabefeld für Eris und wählen Sie
   dann mit den Pfeiltasten und Enter ein Theme.

Alles, was Sie gestalten, liegt in `~/.desk`: `init.yaml`, Ihre Profile, `keys.yaml`, Ihre Ansichten und
`apps.lock`, einfache Dateien zum Lesen, Bearbeiten und Versionieren mit git.
`endue export <folder|file.zip>` nimmt sie auf einen anderen Computer mit (`--with-data` auch den eigenen
Zustand des Desktops, nie Geheimnisse), `endue import` holt sie zurück, ohne Ihre `init.yaml` zu
überschreiben, und `endue doctor` listet jede Datei und ob sie sich so liest, wie ihre Spezifikation es sagt.

<a id="install"></a>

## Installieren

| Plattform | So erhalten Sie es |
| --- | --- |
| macOS, Apple-Chips | Das Disk-Image `darwin-aarch64` aus dem [neuesten Release](https://github.com/endue-ai/endue/releases/latest) |
| macOS, Intel | Nicht veröffentlicht: [aus dem Quellcode bauen](#build-from-source) |
| Linux x86_64, Kommandozeile | `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh \| sh` oder das `endue-cli`-Archiv aus dem [neuesten Release](https://github.com/endue-ai/endue/releases/latest) |
| Windows, Linux-Desktop | Noch nicht veröffentlicht: [aus dem Quellcode bauen](#build-from-source) |

Vergleichen Sie unter macOS die SHA-256-Prüfsumme des Disk-Images mit `SHA256SUMS-macos` auf der
Release-Seite, öffnen Sie das Image und kopieren Sie `endue.app` in den Ordner „Programme“. Danach bietet
die App neue Versionen selbst an.

Der offizielle Befehl heißt `endue`. Im Quellverzeichnis können Sie ihn mit
`cargo run -p desk-cli -- --help` ausprobieren. Bestehende Skripte können `desk` in der aktuellen
Hauptversion weiter verwenden.

<details>
<summary>Von Desk oder von 0.4.0 und früher aktualisieren</summary>

endue ist die grafische Anwendung, die früher Desk hieß. 0.5.0 ändert die Kennung der App in
`ai.endue.desktop`; sie übernimmt daher keine frühere Kopie und startet mit einem neuen Profil. Um ein
früheres Profil zu behalten, beenden Sie endue und kopieren Sie vor dem ersten Start
`~/Library/Application Support/ai.endue.desk` nach `~/Library/Application Support/ai.endue.desktop`.

- Beenden Sie Desk unter macOS, öffnen Sie das neue `.dmg` und starten Sie `Install endue.command`. Das
  Installationsprogramm aktualisiert eine vorhandene Kopie im Programme-Ordner, die es an der Bundle-ID
  erkennt, auch wenn Sie sie umbenannt haben. Bei mehreren Kopien oder einer anderen App namens endue
  öffnen Sie ein Terminal im eingebundenen Disk-Image und führen
  `"./Install endue.command" --to "/Applications/Studio.app"` aus. Ersetzen Sie den Beispielpfad durch den
  Pfad zur bestehenden Desk-App oder einen freien Namen.
- Verwenden Sie unter Windows und Linux das bisherige Paketformat, sofern die Version es anbietet. Windows
  behält das Installationsverzeichnis bei. Das Debian-Paket heißt weiterhin `endue-desk`.
- Beim nächsten Start verwendet die App Ihre Profile und `apps.lock` in `~/.desk` sowie die bisherigen
  Einstellungen, Berechtigungen und Verweise auf Anmeldedaten.

Beim ersten Start einer Version mit dem neuen App-Format konvertiert endue die gespeicherte App-Liste, Profile und Berechtigungen.
Geänderte Konfigurationsdateien erhalten im selben Ordner eine Sicherung mit der Endung `.pre-app`.
Community-Apps mit ausführbarem Code benötigen eine vom Autor mit dem aktuellen SDK erstellte Version.

</details>

<details>
<summary>Das Kommandozeilenwerkzeug auf Linux-Servern mit x86_64</summary>

Das `install-cli.sh` eines Releases lädt das Archiv dieses Releases herunter, prüft es gegen `SHA256SUMS-cli`, legt es in `~/.local/share/endue/cli` ab und verlinkt `endue` nach `~/.local/bin`; `--no-profile` lässt die Startdatei Ihrer Shell unberührt. Um dasselbe von Hand zu tun, laden Sie `endue-cli_<version>_linux-x86_64.tar.gz` und `SHA256SUMS-cli` aus dem [neuesten Release](https://github.com/endue-ai/endue/releases/latest) in ein leeres Verzeichnis. Führen Sie `sha256sum -c SHA256SUMS-cli` und danach `tar -xzf endue-cli_<version>_linux-x86_64.tar.gz` aus. Setzen Sie `ENDUE_BRAIN_URL` auf Ihren brain-v0-Dienst und führen Sie `./endue-cli_<version>_linux-x86_64/bin/endue run "hello"` aus.
[Signierte CLI-Veröffentlichungen prüfen](../../../docs/releasing.md#verify-a-linux-cli-download)

</details>

## endue und endue.ai

[endue.ai](https://endue.ai) ist die Agentenplattform desselben Teams: Agenten, die in der Cloud für Sie
arbeiten. Diese App ist der Open-Source-Desktop, zu dem sie kommen. Melden Sie sich mit einer endue ID an,
und Ihre endue-Agenten und Spaces erscheinen auf dem Desktop neben den lokalen.

Die Anmeldung ist freiwillig. Ohne Konto läuft Eris auf einem Modell auf diesem Rechner oder auf einem
Agentenprogramm, das Sie bereits haben, und alles in diesem Repository funktioniert. endue AI und endue ID
sind geschlossene Dienste; die App erreicht sie nur über die öffentlichen Verträge in
[`specs/`](../../../specs).

**Datenschutz.** endue hat keine Telemetrie. Ein Absturzbericht wird erst gesendet, wenn Sie
das auf der Absturzkarte erlaubt haben, und er nennt weder Sie noch Ihren Rechner.

## Warum endue

Stellen Sie sich die Garage eines Builders vor: ein Raum, in dem der Builder in der Mitte arbeitet, ein
Assistent sich erinnert und nachfragt, Roboterarme die Arbeit tun und jede Wand die Arbeit in der Form
zeigt, die der Builder will. endue ist diese Garage, auf Ihrem Rechner: ein tägliches Werkzeug, das
agenten-nativ ist, Ihre Daten in jeder Ansicht zeichnet und das Sie nach Belieben umgestalten können. Wo
endue steht und wohin es geht, steht in [`docs/roadmap.md`](../../../docs/roadmap.md).

<a id="build-from-source"></a>

## Aus dem Quellcode bauen

```bash
pnpm install
just check && just test
just dev
```

Benötigt werden Rust (die Version ist in `rust-toolchain.toml` festgelegt), Node 22+, pnpm, `just` sowie
cmake und ninja für das Chromium der App (CEF), das ihr erster Build herunterlädt; unter Linux außerdem die
Header von GTK 3, xdo, AppIndicator und ALSA. Die Runtime-Tests laufen in einem Headless-Chromium in der
Version der App, das `just test-e2e` einmalig nach `~/.cache/desk` holt. Die Tests laufen mit
`just test-e2e`, nie direkt über Playwright.

## Mehr erfahren

| Ich möchte | Hier beginnen |
| --- | --- |
| Eine App, eine Ansicht oder ein Theme schreiben | [`docs/apps/authoring.md`](apps/authoring.md), [`examples/`](../../../examples/README.md) |
| Sehen, was eingebaut ist | [`apps/`](../../../apps/README.md) |
| Verstehen, wie die Schichten zusammenspielen | [`docs/architecture.md`](architecture.md) |
| Wissen, warum eine Entscheidung getroffen wurde | [`docs/adr/`](../../../docs/adr) |
| Sehen, wohin endue geht | [`docs/roadmap.md`](../../../docs/roadmap.md) |
| Einen Fehler melden oder eine Änderung vorschlagen | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](../../../AGENTS.md) (die Übersicht, für Menschen und KI-Agenten) |
| Eine Sicherheitslücke melden | [`SECURITY.md`](SECURITY.md) |

## Lizenz

Der Code steht unter der Lizenz [Apache-2.0](../../../LICENSE). Für die Namen endue und Eris sowie die
Logos und Illustrationen in `brand/` gilt das nicht: siehe [brand/LICENSE](../../../brand/LICENSE) und
[TRADEMARK.md](TRADEMARK.md).
