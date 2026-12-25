> Ce document est une traduction. En cas de divergence, la [version anglaise](../../architecture.md) fait foi.

# Architecture d'endue

Ceci est la version française du résumé anglais de la conception. La source de référence est
`docs/ko/desk-structure.md` ; les décisions difficilement réversibles se trouvent dans `docs/adr/`.

endue est un OS conçu comme une seule app : un shell Rust sur Chromium (CEF) et un petit cœur Rust portent un runtime web, et
les fonctions au-dessus de ce runtime, hors réglages et raccourcis, sont des apps. Comme Emacs, le cœur ne garde que des primitives,
et tout le reste peut être modifié pendant que l'app tourne.

L’interface des réglages, les raccourcis par défaut et la sauvegarde des préférences font partie du cœur du runtime, pas des apps. Ils restent disponibles sans aucune app ; les apps peuvent ajouter des raccourcis. [ADR 0055](../../adr/0055-core-settings-and-keybindings.md).

Le shell et l'écran changent : endue est passé de Tauri et des webviews de l'OS à un shell Rust sur Chromium
(CEF), et va vers un compositeur bien à lui dans lequel chaque fenêtre se rend dans son propre processus
([ADR 0140](../../adr/0140-a-wgpu-compositor-over-cef-off-screen-surfaces.md)). L'étape 1 s'est achevée
avec la suppression du shell Tauri ; le shell décrit plus bas est celui de CEF. « Où vont le shell et l'écran », sous le
tableau des couches, détaille les étapes.

## Vue d'ensemble

```text
 off the device ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 ┆  endue AI (cloud brain: agentic loop · models · credits)      changed on the server ┆
 ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄│ specs/brain ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 the user's computer               │                           cost of change
 ┌─────────────────────────────────┴──────────────────────────────┐
 │ Apps         UI (iframe) · logic (Wasm) · tools (MCP, in a VM) │  instant
 │              · connectors (Wasm · MCP · http) · views (data)   │
 ├────────────────────────────────────────────────────────────────┤
 │ Web runtime  compositor (3D/2D) · surfaces · input · layout    │  restart
 │              · UI app host · desk shell (until ADR 0026)       │
 ├────────────────────────────────────────────────────────────────┤
 │ endue bridge specs/bridge · specs/item · specs/view            │  rebuild
 │              · specs/connector → TS client · Rust types        │
 ├────────────────────────────────────────────────────────────────┤
 │ Rust core    permissions · event bus · storage · item index    │  rebuild
 │              · logic app and connector host (Wasm) · VM        │
 │              · built-in connectors · brain clients             │
 ├────────────────────────────────────────────────────────────────┤
 │ Shell (CEF)  windows · browsers · primitives (fs, proc, net,   │  rebuild
 │              audio)                                            │
 ├────────────────────────────────────────────────────────────────┤
 │ OS           macOS · Windows · Linux (signing, notarisation,   │  —
 │              OS permissions)                                   │
 └────────────────────────────────────────────────────────────────┘
```

Les couches supérieures changent pendant que l'app tourne ; les couches inférieures nécessitent une mise à
jour de l'app. Seul endue AI vit hors de l'appareil. Tout le reste s'exécute sur l'ordinateur de l'utilisateur.

Chaque app installable possède un manifeste `app.json`. Les apps intégrées dans `apps/<id>/` et les
apps communautaires utilisent le même format et le même SDK. L’interface du bureau et l’hôte CEF se trouvent dans `desktop/desk/`.

| Couche | Dossiers |
| --- | --- |
| endue AI (cloud) | hors du dépôt ; seuls ses contrats (`specs/brain`, `specs/platform`, `specs/crash`) et leurs clients (`crates/desk-brain-endue`, `crates/desk-platform`) se trouvent ici |
| Apps | `apps/` · `packages/app-sdk` · `specs/app` · `specs/wit` · `examples/` |
| Runtime web | `packages/runtime` : la surface système du bureau (ADR 0160) : l'hôte des apps UI (ADR 0012), les politiques et, jusqu'à la décision de l'ADR 0026, les parties du shell du bureau (ADR 0025) ; dans l'app, il ne place aucune fenêtre et ne tient aucun cadre d’app · `packages/ui` |
| Pont endue | `specs/bridge` · `specs/item`, `specs/view` et `specs/connector`, les contrats de la couche d'intégration (ADR 0032) · `packages/bridge` · `crates/desk-bridge` (types générés depuis ces contrats et `specs/app`) |
| Cœur Rust | `crates/desk-core`, qui sert aussi la couche d'intégration (`data.*`, `connector.*`, `view.*`, `catalog.get`) et définit les connecteurs intégrés `desk.calendar` et `desk.reminders` sur le calendrier de l'OS (ADR 0036, à l'état de proposition), et exécute les connecteurs http d'après leur manifeste, en lisant lui-même leurs jetons (ADR 0106) · `crates/desk-index`, l'index des éléments dans un seul fichier SQLite (ADR 0033) · `crates/desk-app-host`, qui exécute les apps logiques (ADR 0019) et les connecteurs Wasm (ADR 0034, à l'état de proposition) sur Wasmtime · `crates/desk-vm` · `crates/desk-brain*` · `crates/desk-pg`, les sessions PostgreSQL que le cœur sert en `db.*` sous `db:connect`, chacune propre à son app et fermée quand l’app s'arrête ou perd l'autorisation (ADR 0281) |
| Shell (CEF) | `desktop/desk/shell`, l'app `endue-desk` sur winit et CEF (ADR 0143), et `crates/desk-web`, ce que ses schémas d'URL répondent et quel appelant est chaque page, sans le moteur · `crates/desk-sys` · `crates/desk-computer`, l'usage de l'ordinateur sous macOS (captures d'écran, l'arbre d'accessibilité, saisie, apps), que le cœur sert en `computer.*` sous `computer:see` et `computer:control` ; chaque action d'un agent attend l'accord de la personne (ADR 0120, ADR 0123) |
| OS | `desktop/desk/shell/packager` : les paquets, les apps auxiliaires de CEF et leurs entitlements (ADR 0145) · workflow de publication (signature, notarisation) |

## Où vont le shell et l'écran

Jusqu'à l'étape 1, endue était une fenêtre Tauri avec une seule webview de l'OS, et chaque fenêtre de app
un iframe en sandbox dans cette unique page. Le shell et tous les apps partageaient un processus et un fil
principal : une app qui bouclait bloquait tout le bureau, et WebGPU manquait sous Linux. L'ADR 0140 change
cela : chaque fenêtre se rend dans son propre processus, et un compositeur propre à endue, sur wgpu, place
ce qu'elles rendent. Depuis l'étape 1, chaque surface d’app a son propre processus de rendu Chromium :
un processus de rendu qui meurt ne coûte que sa fenêtre. Depuis #83, le compositeur est le seul bureau
(ADR 0156) : chaque surface d’app se rend hors écran dans un navigateur à elle, le compositeur la
dessine là où `crates/desk-wm` place sa fenêtre, et desk-wm mène les gestes des fenêtres, leurs commandes
et le budget des cadres actifs. Ce qui reste web tourne en surfaces système que le compositeur place
au-dessus de toutes les fenêtres (ADR 0160) : la page du bureau lui-même (les barres, Eris, les
notifications, les menus, les réglages et les studios, chaque partie dessinée entière) et la fenêtre
de recherche. Chaque fenêtre utilise sa propre identité. Le shell relie l'hôte d’apps du bureau
au navigateur de chaque app. Option+Entrée ramène le bureau au premier plan et ouvre le champ
de conversation d'Eris (ADR 0280). Tant qu'une autre app est au premier plan, Eris reste en haut de
l'écran comme une petite île, repliée tant qu'il n'y a rien à dire (ADR 0968) : elle dit ce qu'Eris fait,
le raccourci ou son bouton Écrire permet de lui écrire sur place sans quitter cette app (ADR 0872),
et un appui sur Eris ouvre le bureau depuis cet endroit (ADR 0832).
Les demandes d'autorisation et d'approbation des agents se
traitent dans le bureau. Les notifications affichées peuvent aussi être transmises au système selon
`desk.notify.system` (ADR 0240).

Une fenêtre du bureau peut aussi vivre dans une fenêtre du système à elle (ADR 0205, #235). Toute
fenêtre qui montre une app sort du canevas dans un navigateur fenêtré et revient à sa place, quel que
soit l’app ; une fenêtre à onglets emporte l'onglet qu'elle montre, et ses autres onglets restent sur
le canevas.
`crates/desk-wm` lui garde un seul id, dedans comme dehors, si bien que `desk.windows.*` et les outils
d'Eris agissent sur les deux ; une fenêtre sortie garde sa place par écran et quitte la mosaïque, la
cascade, l'étalement et la carte. Chaque sortie ou retour recharge la page de l’app avec l'état
qu'elle a gardé. Le manifeste d'une app dit comment sa fenêtre s'ouvre (ADR 0226, #239) : le bloc
`window` d'une surface donne la première taille de la page et sa plus petite, si la personne peut la
redimensionner, et si elle s'ouvre sur le canevas ou dehors. Le gestionnaire de fenêtres et le shell
lisent les mêmes indications, donc une application s'ouvre de la même façon dans les deux, et
toute application dotée d’une fenêtre peut en ouvrir d’autres avec les mêmes clés qu’un ouvreur
de fichiers (ADR 0212, ADR 0441). La page d'une app et ses appels au pont sont les mêmes sur le
canevas et hors de lui ; seul un glisser s'arrête au bord d'une fenêtre du système.

```text
 desk (Rust, one process): winit · compositor (wgpu) · CEF host · core · updater
        │ surface             │ surface             │ surface              │ no surface
 web app             web app            native app          logic app
 (CEF renderer)         (WebGPU, 3D)          (its own process)      (Wasm, unchanged)
 each: its own process · its own main thread · its own GPU queue · a crash empties one window
```

| Étape | Ce qui change | État |
| --- | --- | --- |
| 0 | Sur l'app Tauri : chaque surface reçoit sa propre origine sur le schéma `desk-app-surface` ; seules les fenêtres visibles et les 8 qui ont eu le focus le plus récemment gardent un cadre vivant ; le travail lourd passe dans des workers ; un cadre qui ne répond plus propose Attendre ou Arrêter sur sa seule fenêtre | fait |
| 1 | Le shell devient un binaire Rust sur winit et CEF (`desktop/desk/shell`, ADR 0143) qui affiche la page actuelle du shell, et Tauri disparaît ; chaque iframe d’app a son propre processus de rendu Chromium ; les tests e2e de l'app le pilotent par le débogage à distance de Chromium (ADR 0144) | fait (#97) : le bureau CEF a remplacé l'app Tauri sous son nom, `endue-desk`, et canary le construit ; WebGPU sous Windows et Linux se vérifie sur ces OS (#61), et la première bêta qui s'installe par le système de mise à jour arrive avec la prochaine ligne de publication |
| 2 | Le compositeur (`crates/desk-compositor`) dessine le bureau et place la texture de chaque surface ; les surfaces parlent un seul protocole (`specs/surface`, ADR 0141) ; CEF rend chaque app hors écran ; le gestionnaire de fenêtres passe de `packages/runtime` à Rust | en cours : le compositeur est le seul bureau, et desk-wm place chaque fenêtre et mène ses gestes, ses commandes et le budget des cadres actifs (#83) ; ce qui reste web tourne en surfaces système, sans app dans la page du bureau (#55) ; vient ensuite l'aspect de la vue déployée |
| 3 | Apps natives : un processus qui parle le protocole des surfaces et le pont via `desk.sock` | prévu |

Le code des apps ne change à aucune étape : le manifeste, le SDK et le format du pont restent. Une app
gagne son propre processus et sa propre origine, et WebGPU sur tous les OS. Seules les fenêtres visibles et
les 8 qui ont eu le focus le plus récemment gardent un processus vivant ; les autres dorment avec leur état
(ADR 0142). Une preuve de concept sur macOS a composé 30 surfaces CEF hors écran avec wgpu, y a fait tourner
WebGPU, et les autres ont continué à peindre pendant qu'on tuait un processus de rendu ; un processus de
rendu léger coûtait environ 40 MiB (ADR 0140). Windows et Linux restent à faire.

## Comme Emacs, comme un OS

Emacs exécute presque tout en Elisp au-dessus d'un petit cœur en C, et on peut le modifier pendant qu'il
tourne. endue adopte la même forme et nomme ses parties comme le ferait un système d'exploitation.

| Rôle | Système d'exploitation | Emacs | endue |
| --- | --- | --- | --- |
| Noyau | noyau | cœur en C | cœur Rust |
| Appels système | appels système | primitives Lisp | API du pont endue |
| Pilotes | pilotes de périphériques | code de liaison avec l'OS | le shell (winit, CEF) + crates Rust |
| Gestionnaire de fenêtres | gestionnaire de fenêtres | frames · windows | compositeur de canevas 3D |
| Shell | shell de terminal | M-x | Eris · palette de commandes |
| Applications | applications | paquets (Elisp) | apps (UI · Wasm · MCP) |
| Données connectées | systèmes de fichiers montés · index de recherche | backends de Gnus · Org agenda | connecteurs · éléments réunis dans un seul index · vues (ADR 0032) · vues universelles sur toute source d'un même format YAML (ADR 0087) |
| Configuration de démarrage | init | init.el | `init.yaml` (profil + apps + réglages) |
| Gestionnaire de paquets | apt · brew | package.el · MELPA | place de marché |
| Surcharge de comportement | aucune | advice · hooks | hooks d'événements · surcharges de commandes |
| Comptes | comptes utilisateur | aucun | endue ID |

Six principes en découlent :

1. **Un cœur minimal.** Le cœur Rust contient des primitives (fs, proc, net, audio, ui), pas des
   fonctionnalités.
2. **Les éléments intégrés sont des apps.** Eris, la barre latérale, la barre d'outils et le changement de
   profil utilisent la même API que les apps de la communauté : l'API n'a donc pas de trous, et même les
   éléments intégrés peuvent être remplacés. Les politiques par défaut du bureau (placement des surfaces,
   fichiers, thèmes, notifications) sont elles aussi des apps `desk.*` faits de données
   seulement (ADR 0017). Le shell du bureau (`mountDesk`) ne l'est pas encore : c'est du code dans
   `packages/runtime` (ADR 0025), jusqu'à ce que l'ADR 0026, encore à l'état de proposition, décide de sa
   place. D'ici là, Eris existe deux fois, dans `apps/eris` et dans le shell (ADR 0027), et les bords du
   bureau aussi : les apps dock, barre d'outils et barre latérale d'un côté, le bord inférieur, le rail et
   la barre des agents du shell de l'autre (ADR 0028).
3. **Tout est commande.** Les clics, la voix, les raccourcis et les agents appellent les mêmes commandes. Tout
   ce qu'une personne peut faire, Eris et les agents peuvent le faire aussi.
4. **Modifier à chaud.** Enregistrer une app le recharge ; l'état de l’app vit dans le stockage du cœur et
   survit au remplacement.
5. **Des hooks partout.** Toute commande peut recevoir des hooks avant et après son exécution, ou être
   remplacée entièrement, comme avec l'advice d'Emacs.
6. **Demander avant de regarder.** Chaque appel de primitive, qu'il vienne d'une personne ou d'un agent, passe
   par la vérification des permissions du pont.

## Ce qui change, et à quelle vitesse

```text
 ┌─ rebuild ──────────────────────────────────────────────────────┐
 │  Rust core · Shell (CEF) · bridge types   restart after update │
 │  ┌─ restart ────────────────────────────────────────────────┐  │
 │  │  web runtime                         window reload, ~2 s │  │
 │  │  ┌─ instant ──────────────────────────────────────────┐  │  │
 │  │  │  one app (iframe · Wasm · MCP)           < 1 s  │  │  │
 │  │  └────────────────────────────────────────────────────┘  │  │
 │  └──────────────────────────────────────────────────────────┘  │
 └────────────────────────────────────────────────────────────────┘
```

Plus on va vers l'intérieur, moins le changement coûte. Pour les utilisateurs, une recompilation se résume à un
redémarrage après une mise à jour automatique ; pour les développeurs, elle implique aussi la compilation, la
signature et la notarisation.

| Portée | Ce qui est rechargé | Objectif | Ce qui continue |
| --- | --- | --- | --- |
| Instantané | l’app modifié (iframe, instance Wasm ou processus MCP) | moins de 1 s | les autres surfaces, le travail en cours, la veille vocale |
| Redémarrage | le runtime web (rechargement de la fenêtre) | environ 2 s | le cœur Rust, les outils MCP, les CLI en cours d'exécution |
| Recompilation | toute l'app (relance après une mise à jour automatique) | temps de téléchargement + quelques secondes | l'état enregistré, les profils, les apps installées |

Le développement suit les trois mêmes étapes : les dossiers d’apps se rechargent à l'enregistrement, le
runtime web utilise le HMR de Vite, et le cœur Rust se recompile avec `cargo watch`.

## Contrats

`specs/` trace la frontière entre ouvert et fermé. Les types du pont, du cerveau et des apps en sont générés
en Rust et en TypeScript, et les deux côtés sont testés avec les mêmes vecteurs. Voir `specs/README.md`.
