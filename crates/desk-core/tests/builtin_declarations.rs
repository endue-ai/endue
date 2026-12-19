//! Every built-in app declares what it uses (ADR 0260). The core installs every
//! `apps/*/app.json` as the desk does, built in, and each scope an app was found to use (asked
//! for, checked, or granted for it by the runtime's opener grant, ADR 0131, or a dialog) is one its
//! declarations cover, so none is refused as undeclared; a scope it never declares is. Values the
//! person names at run time (any folder, computer, program or command id) stand for themselves
//! through an example or two each. An app that runs code is in the table, so a new one is audited.

mod support;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use desk_bridge::{AppKind, AppStatus};
use desk_core::Core;
use serde_json::{Value, json};
use support::*;

/// The openers: ADR 0131's grant of an opened file's folder, anywhere, and their own ask for it.
const OPENERS: &[&str] = &[
    "endue.archives",
    "endue.calendar",
    "endue.data",
    "endue.database",
    "endue.docs",
    "endue.images",
    "endue.notes",
    "endue.player",
    "endue.reader",
    "endue.sheets",
    "endue.slides",
    "endue.web",
];

/// Those that write beside the file they opened, or into a folder the person names.
const SAVERS: &[&str] = &[
    "endue.archives",
    "endue.calendar",
    "endue.data",
    "endue.notes",
    "endue.sheets",
];

/// Those that hand http, https and mailto links to the system in one scope.
const LINKERS: &[&str] = &["endue.docs", "endue.reader", "endue.slides", "endue.web"];

/// Those that show any file they hold in the file manager.
const REVEALERS: &[&str] = &["endue.images", "endue.player", "endue.explorer"];

/// Every other scope in use, by app, from the audit of their code (#346). `/Volumes/USB` stands
/// for a folder outside the home folder, the person's choice.
const USES: &str = r#"{
  "endue.agents": [{ "permission": "studio:manage" }, { "permission": "agents:manage" },
    { "permission": "shell:open", "schemes": ["https"] },
    { "permission": "cmd:invoke", "ids": ["desk.account.sign-in"] }],
  "endue.android-emulator": [{ "permission": "proc:spawn", "commands": ["adb", "emulator",
      "Library/Android/sdk/platform-tools/adb", "Library/Android/sdk/emulator/emulator",
      "Android/Sdk/platform-tools/adb", "Android/Sdk/emulator/emulator",
      "AppData/Local/Android/Sdk/platform-tools/adb", "AppData/Local/Android/Sdk/emulator/emulator"] },
    { "permission": "fs:read", "paths": ["~/Downloads/app.apk"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/screen.png"] }],
  "endue.api-studio": [{ "permission": "proc:spawn", "commands": ["curl"] },
    { "permission": "proc:spawn", "commands": ["/opt/homebrew/opt/curl/bin/curl"] },
    { "permission": "brain:ask" }, { "permission": "shell:open", "schemes": ["http", "https"] },
    { "permission": "fs:read", "paths": ["~/API", "~/API/**"] },
    { "permission": "fs:write", "paths": ["~/API", "~/API/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/API", "/Volumes/USB/API/**"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/API", "/Volumes/USB/API/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/request.json"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/request.json"] }],
  "endue.archives": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.palette.pick", "desk.files.recent-here"] }],
  "endue.astronomy": [],
  "endue.browser": [{ "permission": "web:browse" }, { "permission": "web:control" }],
  "endue.calendar": [{ "permission": "fs:read", "paths": ["~/Calendar/**"] },
    { "permission": "fs:write", "paths": ["~/Calendar/**"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.changed", "desk.files.open",
      "desk.buffers.update", "desk.palette.pick"] },
    { "permission": "ui:notify" },
    { "permission": "data:read", "kinds": ["event"], "sources": ["desk.calendar"] }],
  "endue.chat": [{ "permission": "data:read", "kinds": ["message"] },
    { "permission": "cmd:invoke", "ids": ["example.slack.chat.send", "example.slack.chat.react",
      "desk.palette.pick", "desk.connectors.open"] },
    { "permission": "ui:notify" }, { "permission": "connector:manage" },
    { "permission": "shell:open", "schemes": ["http", "https", "mailto"] }],
  "endue.computer": [{ "permission": "computer:see", "apps": ["com.apple.TextEdit"] },
    { "permission": "computer:control", "apps": ["com.apple.TextEdit"] }],
  "endue.data": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.palette.pick", "desk.buffers.update", "desk.files.recent-here"] }],
  "endue.day": [{ "permission": "data:read", "kinds": ["event", "task", "message"] },
    { "permission": "cmd:invoke", "ids": ["desk.day.morning", "desk.today.open",
      "desk.connectors.open"] }],
  "endue.database": [{ "permission": "proc:spawn", "commands": ["psql", "mysql", "mariadb", "sqlite3"] },
    { "permission": "proc:spawn", "commands": ["pg_dump", "pg_restore"] },
    { "permission": "proc:spawn", "commands": ["/opt/homebrew/opt/libpq/bin/psql"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/shop-2026-11-21-0905.dump"] },
    { "permission": "fs:read", "paths": ["~/Backups/shop.dump"] },
    { "permission": "fs:write", "paths": ["~/.endue/database/restore/c-1.list"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/query.sql"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/query.sql"] },
    { "permission": "fs:write", "paths": ["~/Downloads/**"] },
    { "permission": "fs:read", "paths": ["~/.endue/database/consoles/k-0123456789.sql"] },
    { "permission": "fs:write", "paths": ["~/.endue/database/consoles/k-0123456789.sql"] },
    { "permission": "cmd:invoke", "ids": ["desk.palette.pick", "desk.buffers.open",
      "desk.buffers.update", "desk.buffers.close", "desk.files.reveal", "desk.files.changed"] },
    { "permission": "db:connect", "hosts": ["db.example.test:5432"] }],
  "endue.docker": [{ "permission": "proc:spawn", "commands": ["docker"] },
    { "permission": "cmd:invoke", "ids": ["desk.palette.pick", "desk.buffers.open",
      "desk.buffers.update", "desk.files.open", "endue.terminal.run"] },
    { "permission": "ui:notify" }, { "permission": "shell:open", "schemes": ["http", "https"] }],
  "endue.docker-studio": [{ "permission": "proc:spawn", "commands": ["docker"] },
    { "permission": "brain:ask" }, { "permission": "shell:open", "schemes": ["http", "https"] },
    { "permission": "cmd:invoke", "ids": ["endue.terminal.run", "desk.files.open"] },
    { "permission": "fs:read", "paths": ["/Users/me/app/**"] },
    { "permission": "fs:write", "paths": ["/Users/me/app/**"] }],
  "endue.docs": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.files.recent-here"] }],
  "endue.eris": [{ "permission": "brain:converse" },
    { "permission": "cmd:invoke", "ids": ["desk.files.attach"] },
    { "permission": "fs:read", "paths": ["~/Documents/hello.md"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/notes.md"] }],
  "endue.explorer": [{ "permission": "fs:read", "paths": ["~/Documents/**"] },
    { "permission": "fs:write", "paths": ["~/Documents/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/**"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/**"] },
    { "permission": "fs:read", "paths": ["/Users/me/Desktop/**"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.buffers.list", "desk.palette.pick",
      "endue.terminal.new", "endue.git.status", "endue.docker.copy-out"] }],
  "desk.fleet": [{ "permission": "data:read", "kinds": ["run"] },
    { "permission": "cmd:invoke", "ids": ["desk.fleet.open-run", "endue.permissions.review",
      "endue.permissions.deny", "endue.permissions.cancel-run", "endue.terminal.focus",
      "desk.agents.open", "desk.bar.fleet", "desk.notify.dismiss", "desk.windows.list",
      "endue.terminal.sessions", "desk.agents.usage", "endue.usage.left", "endue.ports.list",
      "endue.ports.left", "endue.traffic.destinations", "endue.git.state", "endue.usage.open",
      "endue.ports.open", "endue.traffic.show", "endue.git-studio.open", "endue.ports.stop"] },
    { "permission": "ui:notify" }],
  "endue.git": [{ "permission": "proc:spawn", "commands": ["git"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.palette.pick", "desk.buffers.open",
      "desk.buffers.update", "endue.git.discard-patch"] }],
  "endue.git-studio": [
    { "permission": "proc:spawn", "commands": ["git"] },
    { "permission": "proc:spawn", "commands": ["gh"] },
    { "permission": "proc:spawn", "commands": ["glab"] },
    { "permission": "shell:open", "schemes": ["https"] },
    { "permission": "brain:ask" }
  ],
  "desk.github": [{ "permission": "net:fetch", "hosts": ["api.github.com"] }],
  "endue.image-studio": [{ "permission": "fs:read", "paths": ["~/Pictures/source.png"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/result.png"] }],
  "endue.images": [{ "permission": "cmd:invoke", "ids": ["desk.files.changed", "desk.files.open",
    "desk.buffers.close", "desk.files.recent-here"] }],
  "desk.inspector": [{ "permission": "perm:manage" }, { "permission": "app:manage" },
    { "permission": "cmd:invoke", "ids": ["desk.inspect.open"] }],
  "endue.knowledge": [{ "permission": "data:read", "kinds": ["record"],
    "sources": ["desk.agent-sessions"] }, { "permission": "connector:manage" },
    { "permission": "fs:write", "paths": ["~/.desk/knowledge/**"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.open"] }],
  "endue.launcher": [{ "permission": "app:manage" },
    { "permission": "cmd:invoke", "ids": ["desk.apps.open", "desk.apps.names"] }],
  "endue.local-agents": [{ "permission": "proc:spawn", "commands": ["claude", "codex", "gemini", "grok",
    "qwen", "copilot", "cursor-agent", "opencode"] }, { "permission": "agents:manage" },
    { "permission": "cmd:invoke", "ids": ["desk.palette.pick"] }],
  "endue.local-models": [{ "permission": "net:connect", "hosts": ["localhost:8080", "127.0.0.1:8080"] },
    { "permission": "net:connect", "hosts": ["studio.local:8080"] },
    { "permission": "net:fetch", "hosts": ["huggingface.co"] },
    { "permission": "proc:spawn", "commands": ["llama-server", "curl", "sysctl", "nvidia-smi"] },
    { "permission": "proc:spawn", "commands": ["/opt/llama/bin/llama-server"] },
    { "permission": "fs:read", "paths": ["~/.endue/local-models/**"] },
    { "permission": "fs:write", "paths": ["~/.endue/local-models/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/model.gguf"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/chat.md"] },
    { "permission": "shell:open", "schemes": ["http", "https"] },
    { "permission": "cmd:invoke", "ids": ["desk.apps.open", "desk.windows.list", "desk.windows.float",
      "desk.windows.pin", "desk.windows.move", "desk.windows.resize", "desk.windows.close",
      "endue.local-models.open", "endue.local-models.eject"] }],
  "endue.mac-windows": [{ "permission": "computer:see" }, { "permission": "computer:control" },
    { "permission": "ui:notify" },
    { "permission": "cmd:invoke", "ids": ["desk.apps.open", "desk.windows.body",
      "desk.windows.resize"] }],
  "endue.mail": [{ "permission": "data:read", "kinds": ["message"] },
    { "permission": "cmd:invoke", "ids": ["example.imap.mail.send", "desk.palette.pick"] },
    { "permission": "ui:notify" }, { "permission": "connector:manage" }],
  "endue.memory": [{ "permission": "memory:read" }, { "permission": "memory:write" }],
  "endue.routines": [{ "permission": "cmd:invoke", "ids": ["desk.routines.list", "desk.routines.add",
    "desk.routines.change", "desk.routines.pause", "desk.routines.remove", "desk.routines.run",
    "desk.routines.stop", "desk.routines.runs", "desk.routines.answer"] }],
  "endue.shortcuts": [{ "permission": "cmd:invoke", "ids": ["desk.shortcuts.list",
    "desk.shortcuts.run-0a1b2c3d"] }],
  "endue.system": [{ "permission": "system:read" },
    { "permission": "system:control", "groups": ["sound", "appearance", "display", "session", "power",
      "radios", "focus"] },
    { "permission": "ui:notify" }],
  "endue.system-map": [{ "permission": "proc:spawn", "commands": ["/usr/sbin/system_profiler",
    "/usr/bin/pmset", "/usr/sbin/ioreg", "/sbin/ifconfig", "/usr/sbin/scutil", "/usr/sbin/arp",
    "/usr/sbin/ndp", "/bin/ps", "/usr/sbin/lsof"] }],
  "endue.network": [{ "permission": "proc:spawn", "commands": ["/usr/sbin/arp", "/sbin/ping",
    "/sbin/route", "/sbin/ifconfig", "/usr/bin/dig", "/usr/sbin/system_profiler"] },
    { "permission": "ui:notify" }, { "permission": "brain:ask" },
    { "permission": "net:connect", "hosts": ["192.168.1.20:22", "192.168.1.20:631"] },
    { "permission": "cmd:invoke", "ids": ["endue.network.devices"] }],
  "endue.notes": [{ "permission": "fs:read", "paths": ["~/Notes/**"] },
    { "permission": "fs:write", "paths": ["~/Notes/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/todo.md"] },
    { "permission": "fs:write", "paths": ["/Volumes/USB/todo.md"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.changed", "desk.buffers.update",
      "desk.files.open", "desk.buffers.switch"] }],
  "endue.onboarding": [{ "permission": "account:manage" }, { "permission": "audio:capture" },
    { "permission": "brain:converse" }, { "permission": "cmd:invoke", "ids": ["desk.eris.play-recording",
      "desk.setup.survey", "desk.setup.apply", "desk.setup.finish", "desk.setup.learn"] }],
  "desk.palette": [{ "permission": "cmd:invoke", "ids": ["*"] },
    { "permission": "cmd:invoke", "ids": ["desk.views.open"] },
    { "permission": "search:read" }, { "permission": "search:system" },
    { "permission": "data:read" }, { "permission": "ui:notify" }],
  "endue.permissions": [{ "permission": "perm:manage" }, { "permission": "app:manage" },
    { "permission": "events:subscribe", "names": ["perm.changed"] },
    { "permission": "cmd:invoke", "ids": ["desk.buffers.list", "desk.runs.list"] }],
  "endue.player": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.files.playlist-entries", "desk.files.recent-here"] }],
  "endue.ports": [{ "permission": "proc:spawn", "commands": ["/bin/ps", "/usr/sbin/lsof", "/usr/bin/git",
    "/usr/bin/xcode-select", "/usr/bin/ps", "/usr/bin/pwdx", "/usr/bin/ss", "/bin/kill"] },
    { "permission": "cmd:invoke", "ids": ["desk.agents.runs", "endue.terminal.sessions",
      "endue.docker-studio.containers", "desk.agents.stop", "endue.terminal.interrupt",
      "endue.docker-studio.stop", "endue.terminal.new", "endue.terminal.send"] },
    { "permission": "ui:notify" }],
  "endue.projects": [{ "permission": "data:read", "kinds": ["task"] },
    { "permission": "cmd:invoke", "ids": ["desk.github.task.move", "desk.palette.pick",
      "desk.connectors.open"] },
    { "permission": "shell:open", "schemes": ["https"] }, { "permission": "connector:manage" }],
  "endue.reader": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.files.recent-here"] }],
  "endue.replay": [{ "permission": "computer:see" }, { "permission": "ui:notify" },
    { "permission": "cmd:invoke", "ids": ["desk.apps.open"] }],
  "endue.screens": [{ "permission": "net:connect", "hosts": ["studio.local:5900"] },
    { "permission": "net:connect", "hosts": ["192.168.1.20:5901"] }],
  "endue.sheets": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.buffers.update", "desk.files.recent-here"] }],
  "endue.sidebar": [{ "permission": "app:manage" }],
  "endue.slides": [{ "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed",
    "desk.files.recent-here"] }],
  "endue.social-studio": [{ "permission": "data:read", "kinds": ["entry", "metric", "record"] },
    { "permission": "cmd:invoke", "ids": ["desk.connectors.open", "endue.social.post.publish",
      "endue.social.post.reply", "endue.social.post.delete"] },
    { "permission": "shell:open", "schemes": ["https"] }, { "permission": "connector:manage" },
    { "permission": "fs:read", "paths": ["~/Documents/Social Studio/**"] },
    { "permission": "fs:write", "paths": ["~/Documents/Social Studio/**"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/jacket.jpg"] },
    { "permission": "brain:ask" }, { "permission": "account:manage" }],
  "endue.terminal": [{ "permission": "proc:spawn", "commands": ["zsh", "bash", "fish", "sh", "pwsh",
    "powershell", "cmd"], "pty": true },
    { "permission": "proc:spawn", "commands": ["/opt/homebrew/bin/nu"], "pty": true },
    { "permission": "proc:spawn", "commands": ["docker"], "pty": true },
    { "permission": "ui:notify" },
    { "permission": "shell:open", "schemes": ["http", "https", "mailto"] },
    { "permission": "cmd:invoke", "ids": ["desk.buffers.open", "desk.buffers.update",
      "desk.buffers.close"] },
    { "permission": "cmd:invoke", "ids": ["endue.terminal.focus", "endue.git-studio.graph"] }],
  "endue.toolbar": [{ "permission": "app:manage" }],
  "endue.traffic": [{ "permission": "proc:spawn", "commands": ["/usr/bin/nettop"] },
    { "permission": "proc:spawn", "commands": ["/usr/bin/nettop", "/bin/ps"] },
    { "permission": "proc:spawn", "commands": ["/usr/bin/ss", "/usr/sbin/ss", "/usr/bin/ps"] },
    { "permission": "cmd:invoke", "ids": ["desk.agents.runs", "endue.terminal.sessions"] },
    { "permission": "fs:read", "paths": ["~/.endue/traffic/**"] },
    { "permission": "fs:write", "paths": ["~/.endue/traffic/**"] },
    { "permission": "net:fetch", "hosts": ["download.db-ip.com"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/places.mmdb"] },
    { "permission": "brain:ask" },
    { "permission": "cmd:invoke", "ids": ["desk.apps.open"] },
    { "permission": "ui:notify" },
    { "permission": "cmd:invoke", "ids": ["endue.ports.stop", "desk.agents.stop"] }],
  "endue.usage": [{ "permission": "cmd:invoke", "ids": ["desk.agents.accounts", "desk.agents.usage",
      "desk.agents.limits", "desk.agents.reporter", "desk.agents.runs", "desk.agents.list",
      "desk.agents.reporter-install", "desk.agents.reporter-remove", "desk.apps.open",
      "desk.windows.list", "desk.windows.float", "desk.windows.pin", "desk.windows.resize",
      "desk.windows.close"] },
    { "permission": "events:subscribe", "names": ["agents.usage.changed", "agents.limits.changed"] },
    { "permission": "ui:notify" }],
  "desk.universal": [{ "permission": "data:read", "kinds": ["task"], "sources": ["desk.github"] },
    { "permission": "cmd:invoke", "ids": ["endue.chat.show"] }, { "permission": "view:manage" },
    { "permission": "fs:read", "paths": ["~/views/board.yaml"] },
    { "permission": "fs:read", "paths": ["/Volumes/USB/board.yaml"] },
    { "permission": "net:fetch", "hosts": ["status.example.com"] },
    { "permission": "net:fetch", "hosts": ["192.168.1.20:8443"] }],
  "desk.views": [{ "permission": "data:read" }, { "permission": "view:manage" },
    { "permission": "cmd:invoke", "ids": ["desk.universal.open", "desk.palette.pick"] },
    { "permission": "connector:manage" },
    { "permission": "shell:open", "schemes": ["http", "https", "mailto"] }],
  "endue.web": [{ "permission": "fs:read", "paths": ["/Volumes/USB/Site/assets/**"] },
    { "permission": "cmd:invoke", "ids": ["desk.files.open", "desk.files.changed"] }]
}"#;

fn repo_apps() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps")
}

/// Every audited app and its exercised scopes, including apps that need none.
fn uses() -> BTreeMap<String, Vec<Value>> {
    let mut uses: BTreeMap<String, Vec<Value>> = serde_json::from_str(USES).unwrap();
    let mut add = |apps: &[&str], scope: Value| {
        for app in apps {
            uses.entry((*app).to_owned())
                .or_default()
                .push(scope.clone());
        }
    };
    for folder in [
        "~/Downloads/**",
        "/Volumes/USB/Photos/**",
        "C:/Users/me/Pictures/**",
    ] {
        add(
            OPENERS,
            json!({ "permission": "fs:read", "paths": [folder] }),
        );
    }
    add(
        SAVERS,
        json!({ "permission": "fs:write", "paths": ["/Volumes/USB/Photos/**"] }),
    );
    let links = json!({ "permission": "shell:open", "schemes": ["http", "https", "mailto"] });
    add(LINKERS, links);
    for file in ["~/Pictures/beach.png", "/Volumes/USB/Photos/beach.png"] {
        add(
            REVEALERS,
            json!({ "permission": "shell:open", "paths": [file] }),
        );
    }
    uses
}

/// Whether an app of `kind` runs code under its own id: data and files others load do not.
fn runs_code(kind: AppKind) -> bool {
    !matches!(
        kind,
        AppKind::Policy
            | AppKind::Library
            | AppKind::View
            | AppKind::Theme
            | AppKind::DesignSystem
            | AppKind::Pack
    )
}

fn request(core: &Core, caller: &str, permission: Value) -> Value {
    let params = json!({ "permission": permission });
    call(core, caller, "perm.request", params).unwrap()
}

#[test]
fn every_builtin_app_declares_what_it_uses() {
    let home = home("builtin-declarations");
    let core = Core::new(roots(&home)).with_prompter(SayYes);
    let folders = std::fs::read_dir(repo_apps()).unwrap().flatten();
    let folders = folders.filter(|e| e.path().join("app.json").is_file());
    let installed = core.install_apps_in(&repo_apps(), true);
    assert_eq!(
        installed.len(),
        folders.count(),
        "the core reads every app.json"
    );
    let uses = uses();
    let never = json!({ "permission": "update:manage" });
    for app in &installed {
        let ready = app.status == AppStatus::Ready;
        assert!(ready, "{}: {:?}", app.id, app.error);
        let manifest = app.manifest.as_ref().unwrap();
        // A connector bound to the endue account declares nothing: the core calls the account's
        // connectors for it, with the desk's key (ADR 0409).
        let endue = serde_json::to_value(manifest).unwrap()["connector"]["binding"] == "endue";
        let scopes = uses.get(&app.id);
        if scopes.is_some_and(Vec::is_empty) {
            assert!(
                manifest
                    .permissions
                    .as_deref()
                    .unwrap_or_default()
                    .is_empty(),
                "{} needs no permissions",
                app.id
            );
        }
        assert_eq!(
            scopes.is_some(),
            runs_code(manifest.kind) && !endue,
            "{} is in the table if it runs code",
            app.id
        );
        // None declares update:manage, so it is refused unasked: the declarations bound each one.
        let refused = request(&core, &app.id, never.clone());
        let undeclared = json!({ "granted": false, "reason": "undeclared" });
        assert_eq!(refused, undeclared, "{}", app.id);
    }
    for (app, scopes) in uses {
        assert!(installed.iter().any(|p| p.id == app), "{app} is built in");
        for scope in scopes {
            let answer = request(&core, &app, scope.clone());
            assert_eq!(answer["granted"], true, "{app} uses {scope}: {answer}");
        }
    }
}
