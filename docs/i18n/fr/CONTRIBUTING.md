> Ce document est une traduction. En cas de divergence, la [version anglaise](../../../CONTRIBUTING.md) fait foi.

# Contribuer à endue

Merci de votre aide. `endue-ai/endue` contient le code source de chaque version publiée. L'équipe développe endue
dans un dépôt à part, et chaque version arrive ici en un seul commit (ADR 1003). Une modification fusionnée ici
disparaîtrait à la version suivante : ce dépôt accepte donc des issues, pas des pull requests.

## Ce qui aide

- **Un bug** : ouvrez une issue avec le formulaire « Bug report ». Les étapes les plus courtes qui le montrent
  aident le plus.
- **Un souhait** : ouvrez une issue avec le formulaire « Feature request » et dites ce que vous voulez faire.
- **Une correction que vous avez trouvée** : indiquez dans l'issue où se trouve le défaut et ce que vous
  changeriez. L'équipe écrit la modification, qui arrive avec une version.
- **Un thème, un système de design ou une vue pour le marché** : ouvrez une issue et joignez son paquet. Les
  étapes sont dans `market/themes/README.md` et les dossiers voisins.
- **Une question ou une application à montrer** : GitHub Discussions.
- **Une faille de sécurité** : jamais dans une issue. `SECURITY.md` explique comment la signaler en privé.

## Le compiler vous-même

Commencez par `AGENTS.md` : il contient la carte du dépôt, les commandes et les règles communes aux humains et aux
agents IA. Tout le travail passe par `just`, le même point d'entrée que celui de la CI :

```bash
just dev       # run the desktop app
just test      # unit tests (Rust and TypeScript)
just check     # formatting, lints and types
just codegen   # regenerate types from specs/
```

Vous pouvez modifier endue et partager votre version sous Apache-2.0, avec un nom et une apparence qui lui sont
propres : voir `TRADEMARK.md`.

## Licence

Le texte, le code ou le paquet que vous envoyez pour endue est distribué sous licence Apache-2.0, comme le dit la
section 5 de la licence ou, pour un paquet, sous la licence qu'il indique. Les fichiers de `brand/` ne sont pas
ouverts aux contributions ; voir `TRADEMARK.md`.
