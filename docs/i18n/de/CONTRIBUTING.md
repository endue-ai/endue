> Dies ist eine Übersetzung. Bei Abweichungen ist die [englische Fassung](../../../CONTRIBUTING.md) maßgeblich.

# Zu endue beitragen

Danke für die Unterstützung. `endue-ai/endue` enthält den Quellcode jeder veröffentlichten Version. Das Team
entwickelt endue in einem eigenen Repository, und jede Version kommt hier als ein Commit an (ADR 1003). Eine hier
gemergte Änderung wäre mit der nächsten Version wieder weg. Deshalb nimmt dieses Repository Issues an, keine Pull
Requests.

## Was hilft

- **Ein Fehler**: ein Issue mit dem Formular „Bug report“ eröffnen. Am meisten helfen die kürzesten Schritte, die
  ihn zeigen.
- **Ein Wunsch**: ein Issue mit dem Formular „Feature request“ eröffnen und beschreiben, was erreicht werden soll.
- **Eine gefundene Lösung**: im Issue sagen, wo der Fehler liegt und was zu ändern wäre. Das Team schreibt die
  Änderung, und sie kommt mit einer Version.
- **Ein Theme, ein Designsystem oder eine Ansicht für den Markt**: ein Issue eröffnen und das Bündel anhängen. Die
  Schritte stehen in `market/themes/README.md` und den Ordnern daneben.
- **Eine Frage oder eine App zum Zeigen**: GitHub Discussions.
- **Eine Sicherheitslücke**: nie in ein Issue. `SECURITY.md` beschreibt, wie sie vertraulich gemeldet wird.

## Selbst bauen

Der Einstieg ist `AGENTS.md`: Dort stehen die Übersicht über das Repository, die Befehle und die Regeln, die für
Menschen und KI-Agenten gleichermaßen gelten. Alle Arbeit läuft über `just`, denselben Einstiegspunkt, den auch die
CI verwendet:

```bash
just dev       # run the desktop app
just test      # unit tests (Rust and TypeScript)
just check     # formatting, lints and types
just codegen   # regenerate types from specs/
```

endue darf geändert und als eigene Version unter Apache-2.0 weitergegeben werden, mit eigenem Namen und eigenem
Aussehen: siehe `TRADEMARK.md`.

## Lizenz

Text, Code oder ein Bündel, das für endue eingesandt wird, steht nach Abschnitt 5 der Lizenz unter Apache-2.0, ein
Bündel unter der Lizenz, die es nennt. Dateien in `brand/` sind nicht für Beiträge offen; siehe `TRADEMARK.md`.
