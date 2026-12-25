> Ce document est une traduction. En cas de divergence, la [version anglaise](../../../README.md) fait foi.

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

Le bureau open source où Eris, la secrétaire qui y vit, pilote tout l'ordinateur, crée les apps que vous lui demandez et mène vos agents, le tout sur un seul canevas.

[Site web](https://endue.ai) · [Télécharger](#install) ·
[Les cinq premières minutes](#your-first-five-minutes) · [Écrire une app](apps/authoring.md) ·
[Feuille de route](../../../docs/roadmap.md)

[![Version](https://img.shields.io/github/v/release/endue-ai/endue?label=release)](https://github.com/endue-ai/endue/releases/latest)
[![Licence : Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](../../../LICENSE)
![Plateforme : macOS](https://img.shields.io/badge/platform-macOS-lightgrey)

<a href="#install"><img src="../../../docs/media/readme/hero.gif" alt="Une ligne tapée pour Eris : elle règle le volume à 30 %, active Ne pas déranger, rejoint la réunion Zoom de 10 h 30 et passe le bureau en mode clair, chaque étape sur sa carte, puis dit ce qu'elle a fait" width="49%"></a> <img src="../../../docs/media/readme/relay.gif" alt="Une phrase à Eris confie trois tâches à trois agents à la fois : ses fils de lumière partent vers Claude Code et Codex, leurs réponses reviennent vers elle, le relais des deux attend un instant auprès d'elle puis part vers Miso, qui rédige les notes de version, et elle résume le tout" width="49%">

</div>

endue est une app de bureau qui est un OS à elle seule. Un terminal, un navigateur, Git, des bases de données, des documents et vos agents s'ouvrent comme fenêtres sur un seul canevas, et Eris, la secrétaire qui y vit, fait ce que vous demandez à travers tout cela et à travers l'ordinateur lui-même : ses réglages, ses autres apps et leurs fenêtres. Demandez-lui un outil, elle le crée sous forme d'app. Confiez-lui un travail, elle le répartit entre Claude Code, Codex et vos agents endue, et les fait avancer ensemble. Chaque écran est une app que vous pouvez restyler, réécrire ou retirer pendant qu'elle tourne. Le code est sous Apache-2.0, il n'y a pas de télémétrie, et tout fonctionne sans compte.

> [!NOTE]
> endue est jeune et change vite. À partir de la version 0.5.0, l'app macOS, pour puce Apple, est signée,
> notariée et se met à jour elle-même. Les paquets de bureau pour Windows et Linux ne sont pas encore publiés ; sous Linux, il y a
> l'outil en ligne de commande.

## Ce que fait Eris

Appuyez sur `Enter` sur le bureau et tapez, ou dites « Hey Eris ». Elle répond avec les commandes du bureau lui-même, montre chaque étape sur une carte à côté d'elle au fur et à mesure, et dit ce qu'elle a fait. Elle fonctionne avec un modèle sur cet ordinateur, un serveur compatible OpenAI que vous indiquez, un programme d'agent que vous avez déjà, ou endue AI une fois connecté.

### Elle pilote tout l'ordinateur

Une phrase atteint tout ce que fait l'ordinateur, pas seulement le bureau :

- **Réglages.** Volume, sortie et entrée audio, luminosité, mode clair ou sombre, Night Shift et True Tone, Ne pas déranger, Wi-Fi et Bluetooth, rétroéclairage du clavier, mode économie d'énergie, maintien en éveil, verrouillage et veille.
- **Les autres apps.** Elle ouvre une app ou un document, y bascule, fait ce que ses menus proposent, déplace, redimensionne et ferme ses fenêtres, la masque ou la quitte. Les fenêtres de votre Mac peuvent se poser sur le canevas en cartes vivantes ; un clic fait venir la vraie.
- **Vos propres outils.** Elle lance vos Raccourcis par leur nom, lit Mail, Notes, Rappels, Calendrier et les pages Safari, et écrit une note, un brouillon ou un événement une fois la carte approuvée.
- **L'écran.** Elle regarde, trouve une commande et la montre, et peut cliquer et taper dans une fenêtre derrière la vôtre sans prendre votre pointeur ni votre clavier. Dès que vous touchez la souris ou le clavier, elle attend.

Ce qu'elle fait a un niveau : elle demande avant tout ce qui compte, une phrase ou un raccourci (« stop everything ») arrête tout, et Annuler reprend une demande entière en une seule étape. Sur macOS, les programmes qu'un agent lance tournent confinés aux dossiers et aux hôtes qui leur ont été accordés.

<img src="../../../docs/media/readme/mac.gif" alt="Quatre fenêtres du Mac lui-même, Safari, Mail, Calendrier et Musique, gardées sur le bureau en images en direct et rangées côte à côte ; une phrase à Eris et elle lit le mail de Northwind, ajoute l'appel au Calendrier du Mac, où il apparaît, et lance Focus Mix avec un raccourci" width="100%">

### Elle est là, au-dessus de chaque app

Derrière une autre app, Eris se tient dans un petit îlot en haut de l'écran. Replié dans la barre des menus, il dit ce
qu'elle fait. Sous le pointeur, il s'ouvre sur ce qu'elle et vos agents sont en train de faire. `Option+Enter` permet de lui
écrire depuis n'importe quelle app, qui reste au premier plan ; elle répond au même endroit, et ce qu'elle doit vous
demander, vous l'autorisez ou le refusez là aussi.

<img src="../../media/readme/island.png" alt="L'îlot d'Eris en haut de l'écran, à trois moments : replié dans la barre des menus pendant qu'elle attend Codex ; ouvert sous le pointeur, avec ce qu'elle et deux agents font, un bouton Type et le micro ; et demandant d'autoriser une action" width="100%">

### Demandez une app, obtenez une app

« Fais-moi une app pour ma liste de lecture » aboutit à une app, en quelques secondes et avec n'importe quel cerveau, même le plus petit modèle local. Elle part d'une checklist, de notes, d'un compteur, d'un minuteur, d'un tableau ou d'un graphique, ou écrit la page elle-même, l'ouvre dans une fenêtre et la met dans le lanceur ; l'app garde ses données et est toujours là après un redémarrage. Annuler la retire. Un schéma ou une page qu'elle veut seulement vous montrer est un croquis, gardé une semaine sauf si vous le conservez. Ce qu'elle crée est une app comme les apps intégrées : ouvrez-la, restylez-la, ou demandez-lui de la changer.

<img src="../../../docs/media/readme/make.gif" alt="Eris lit la note Reading, crée une app Reading list à partir des quatre livres qu'elle contient et l'ouvre dans une fenêtre à côté de la note, où deux livres sont cochés" width="100%">

### Un seul bureau pour tous vos agents

Claude Code, Codex et vos agents endue travaillent à côté d'elle. Confiez un travail à Eris : elle le découpe en parties qui tournent en même temps, confie chacune à l'agent dont la session contient déjà le travail, ou au plus adapté, ou à celui à qui il reste le plus de sa limite, et dit quelle raison elle a retenue. Chaque agent flotte sur le bureau sous son propre visage, relié à elle par un fil ; le travail passe d'un agent au suivant comme un témoin de relais, et elle le garde jusqu'à votre accord quand il a besoin de vous. Le panneau des tâches compte ce qui est fait, et la **carte du travail** dessine vos propres fenêtres et chaque travail d'Eris comme des îles : appuyez sur l'une d'elles pour y aller.

<img src="../../../docs/media/readme/agents.gif" alt="Les sessions de Claude Code et de Codex sont ouvertes sur le bureau ; une phrase à Eris répartit le travail : Claude Code corrige le test instable, Codex met à jour la documentation de l'API et l'agent endue Miso attend son tour pour rédiger les notes de version ; chacun flotte au bout d'un fil vers elle, et son panneau de tâches montre qui travaille et qui attend jusqu'à ce que les trois aient fini" width="100%">

### Elle se souvient, et elle apprend

Elle garde sa mémoire sur cet ordinateur, et vous pouvez tout lire et tout effacer. Montrez-lui une tâche une fois et elle la garde comme compétence ; donnez une phrase à une suite d'étapes et elle l'apprend. Avec la mémoire de l'écran activée, elle retrouve où vous avez vu quelque chose. Chaque course laisse une courte rediffusion à regarder, gardée une semaine, et des sous-titres en direct dans votre langue suivent un appel ou une vidéo. Elle ouvre la journée par un briefing, la termine par un bilan, et vous met au courant à votre retour.

## Le bureau autour d'elle

### Un canevas que l'on parcourt, pas des écrans entre lesquels on bascule

Le bureau est un seul vaste canevas. Les fenêtres restent là où vous les posez et c'est vous qui passez de
l'une à l'autre : faites défiler, ou maintenez Shift et faites glisser, pour parcourir le canevas, et la
carte dans le coin montre où vous êtes. Faites glisser une fenêtre vers un bord pour qu'elle prenne la moitié
de l'écran ou vers un coin pour un quart, étalez tout pour en choisir une, gardez des bureaux séparés pour
des travaux séparés, et sortez n'importe quelle fenêtre dans une fenêtre du système à elle, puis ramenez-la
sur le bureau. Les fenêtres que son travail ouvre se regroupent sur une île à côté des vôtres, qui gardent ainsi le clavier.

<img src="../../../docs/media/readme/canvas.gif" alt="Le canevas défile vers d'autres fenêtres et revient pendant que la carte suit, une fenêtre glissée vers le bord gauche prend la moitié de l'écran, une autre glissée vers un coin en prend un quart, et les fenêtres s'étalent pour en choisir une" width="100%">

### Façonnez chaque vue et chaque app jusqu'à ce que l'interface disparaisse

Rien à l'écran n'est figé. Changez de thème et de système de design, réaffectez les touches, ou appliquez
votre propre style et votre propre script à la page de n'importe quel app, vous-même ou en le demandant à
Eris (« agrandis le texte des notes »). Les vues sont des données, les thèmes sont des valeurs sans code, et
une fonctionnalité intégrée est une app au même format de dossier que les vôtres : remplacez-la ou
désactivez-la. Les profils enregistrent un ensemble d’apps, des réglages et une disposition, et l'on
passe de l'un à l'autre en une seule étape.

### Déjà inclus

Un terminal, un navigateur, un explorateur de fichiers, des notes et Git Studio ; des visionneuses pour les feuilles de calcul, les documents,
les présentations, les PDF, les livres numériques, les images, la vidéo, les archives et les données
structurées ; un calendrier, les e-mails, et une seule interface pour toutes les messageries instantanées ;
Ports, Traffic et Usage pour ce que font vos agents et vos programmes. Docker Studio, API Studio, un client de
bases de données, Image Studio, un client pour les modèles de langage qui tournent sur cet ordinateur et d'autres
viennent du marché : demandez ce que l'un d'eux fait, et le bureau vous le propose. Chacun est une app dans
[`apps/`](../../../apps/README.md). Pour écrire le vôtre, copiez le plus petit depuis
[`examples/`](../../../examples/README.md) et lancez `just dev` : enregistrer un fichier ne recharge que ce
app.

<a id="your-first-five-minutes"></a>

## Vos cinq premières minutes

1. **Installez endue** depuis la [dernière version](https://github.com/endue-ai/endue/releases/latest) et
   ouvrez-le (la section [Installation](#install) donne les détails).
2. **Faites la connaissance d'Eris.** Le premier lancement vous la présente et demande l'accès au microphone
   (**Not now** convient) et un endue ID (**Skip for now** convient : rien n'exige de compte).
3. **Ouvrez quelque chose.** Appuyez sur `Mod+Alt+L` (`Mod` correspond à `Cmd` sous macOS), tapez `term` et
   appuyez sur Enter. Faites de même pour `notes`. `Mod+K` cherche dans les apps, les commandes, les
   documents et les fichiers en une seule liste.
4. **Déplacez-vous.** Faites défiler, ou maintenez Shift et faites glisser, pour parcourir le canevas.
   Faites glisser le titre d'une fenêtre vers le bord gauche pour lui donner la moitié de l'écran.
5. **Demandez.** Appuyez sur `Enter` sur le bureau et tapez une phrase : « baisse le volume », « mets Safari
   sur la moitié gauche », « fais-moi une app pour mes courses ». Tapez `tile` pour disposer les fenêtres.
6. **Faites-le vôtre.** Tapez `theme studio` dans le champ de conversation, puis choisissez un thème avec
   les flèches et Enter.

Tout ce que vous façonnez vit dans `~/.desk` : `init.yaml`, vos profils, `keys.yaml`, vos vues et
`apps.lock`, de simples fichiers à lire, modifier et garder dans git. `endue export <folder|file.zip>`
les emporte vers un autre ordinateur (`--with-data` ajoute l'état propre du bureau, jamais les secrets),
`endue import` les ramène sans écraser votre `init.yaml`, et `endue doctor` liste chaque fichier en disant
s'il se lit comme le veut sa spécification.

<a id="install"></a>

## Installation

| Plateforme | Où l'obtenir |
| --- | --- |
| macOS, puce Apple | L'image disque `darwin-aarch64` de la [dernière version](https://github.com/endue-ai/endue/releases/latest) |
| macOS, processeur Intel | Pas publié : [compilez depuis les sources](#build-from-source) |
| Linux x86_64, ligne de commande | `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh \| sh`, ou l'archive `endue-cli` de la [dernière version](https://github.com/endue-ai/endue/releases/latest) |
| Windows, Linux (app de bureau) | Pas encore publié : [compilez depuis les sources](#build-from-source) |

Sous macOS, comparez le SHA-256 de l'image disque avec celui indiqué dans `SHA256SUMS-macos` sur la page de
la version, puis ouvrez l'image et copiez `endue.app` dans Applications. L'app propose
ensuite elle-même les nouvelles versions.

La commande officielle est `endue`. Depuis les sources, essayez `cargo run -p desk-cli -- --help`. Les
scripts existants peuvent continuer à utiliser `desk` pendant la version majeure actuelle.

<details>
<summary>Mettre à jour depuis Desk, ou depuis la version 0.4.0 ou une version antérieure</summary>

L'application graphique Desk s'appelle désormais endue. La version 0.5.0 change l'identifiant de
l'application en `ai.endue.desktop` : elle ne prend donc pas la place d'une copie antérieure et démarre avec
un nouveau profil. Pour conserver un profil antérieur, quittez endue et copiez
`~/Library/Application Support/ai.endue.desk` vers `~/Library/Application Support/ai.endue.desktop` avant le
premier lancement.

- Sous macOS, quittez Desk, ouvrez le nouveau fichier `.dmg` et lancez `Install endue.command`. Le programme
  met à jour la copie existante dans Applications, qu'il retrouve grâce à son identifiant de bundle, même si
  vous l'avez renommée. Si vous avez plusieurs copies ou une autre application nommée endue, ouvrez un
  terminal dans l'image disque montée et exécutez
  `"./Install endue.command" --to "/Applications/Studio.app"`. Remplacez le chemin proposé par celui de
  votre copie de Desk ou par un nom disponible.
- Sous Windows et Linux, utilisez le même format de paquet que pour votre installation actuelle s'il est
  proposé. Windows conserve le dossier d'installation. Le paquet Debian s'appelle toujours `endue-desk`.
- Au prochain lancement, l'application retrouve les profils et `apps.lock` dans `~/.desk`, ainsi que les
  réglages, les autorisations et les références aux identifiants.

Au premier lancement de la version qui prend en charge le format des apps, endue convertit votre liste d’apps, vos profils et vos autorisations.
Chaque fichier de configuration modifié conserve une copie avec le suffixe `.pre-app` dans son dossier.
Les auteurs d’apps communautaires contenant du code exécutable doivent publier une version compilée avec le SDK actuel.

</details>

<details>
<summary>L'outil en ligne de commande sur les serveurs Linux x86_64</summary>

Le `install-cli.sh` d'une version télécharge l'archive de cette version, la vérifie avec `SHA256SUMS-cli`, la range dans `~/.local/share/endue/cli` et lie `endue` dans `~/.local/bin` ; `--no-profile` laisse le fichier de démarrage de votre shell tel quel. Pour faire la même chose à la main, téléchargez `endue-cli_<version>_linux-x86_64.tar.gz` et `SHA256SUMS-cli` depuis la [dernière version](https://github.com/endue-ai/endue/releases/latest) dans un répertoire vide. Lancez `sha256sum -c SHA256SUMS-cli`, puis `tar -xzf endue-cli_<version>_linux-x86_64.tar.gz`. Définissez `ENDUE_BRAIN_URL` sur votre service brain v0 et lancez `./endue-cli_<version>_linux-x86_64/bin/endue run "hello"`.
[Vérifier les versions signées de la CLI](../../../docs/releasing.md#verify-a-linux-cli-download)

</details>

## endue et endue.ai

[endue.ai](https://endue.ai) est la plateforme d'agents de la même équipe : des agents qui travaillent pour
vous dans le cloud. Cette app est le bureau open source qui les accueille. Connectez-vous avec un endue ID
et vos agents et espaces endue apparaissent sur le bureau à côté des agents locaux.

La connexion est facultative. Sans compte, Eris tourne sur un modèle présent sur cet ordinateur ou sur un
programme d'agent que vous avez déjà, et tout ce qui se trouve dans ce dépôt fonctionne. endue AI et endue ID
sont des services fermés ; l'app ne les atteint que par les contrats publics de
[`specs/`](../../../specs).

**Confidentialité.** endue n'a aucune télémétrie. Un rapport de plantage n'est envoyé
qu'après votre accord sur la carte de plantage, et il ne nomme ni vous ni votre ordinateur.

## Pourquoi endue

Imaginez le garage d'un bâtisseur : une seule pièce où le bâtisseur travaille au centre, un assistant se
souvient et demande, des bras robotisés font le travail, et chaque mur montre le travail dans la forme que le
bâtisseur veut. endue est ce garage, sur votre ordinateur : un outil quotidien, natif pour les agents, qui
dessine vos données dans n'importe quelle vue et qu'il vous appartient de remodeler. Où il en est et où il va
se trouve dans [`docs/roadmap.md`](../../../docs/roadmap.md).

<a id="build-from-source"></a>

## Compiler depuis les sources

```bash
pnpm install
just check && just test
just dev
```

Il vous faut Rust (la version est fixée dans `rust-toolchain.toml`), Node 22+, pnpm, `just`, ainsi que
cmake et ninja pour le Chromium de l'app (CEF), que son premier build télécharge ; sous Linux, aussi les
en-têtes de GTK 3, xdo, AppIndicator et ALSA. Les tests du runtime tournent dans un Chromium headless de la
version même de l'app, que `just test-e2e` télécharge une fois dans `~/.cache/desk`. Lancez-les avec
`just test-e2e`, jamais avec Playwright directement.

## En savoir plus

| Je veux | Commencer ici |
| --- | --- |
| Écrire une app, une vue ou un thème | [`docs/apps/authoring.md`](apps/authoring.md), [`examples/`](../../../examples/README.md) |
| Voir ce qui est intégré | [`apps/`](../../../apps/README.md) |
| Comprendre comment les couches s'articulent | [`docs/architecture.md`](architecture.md) |
| Savoir pourquoi une décision a été prise | [`docs/adr/`](../../../docs/adr) |
| Voir où va endue | [`docs/roadmap.md`](../../../docs/roadmap.md) |
| Signaler un bug ou suggérer une modification | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](../../../AGENTS.md) (la carte, pour les humains comme pour les agents IA) |
| Signaler une vulnérabilité | [`SECURITY.md`](SECURITY.md) |

## Licence

Le code est distribué sous licence [Apache-2.0](../../../LICENSE). Les noms, logos et illustrations endue et
Eris présents dans `brand/` ne le sont pas : voir [brand/LICENSE](../../../brand/LICENSE) et
[TRADEMARK.md](TRADEMARK.md).
