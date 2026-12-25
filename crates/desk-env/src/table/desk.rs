//! The desk's own variables.

variables! { Person, PERSON:
    /// The program `desk open` starts, as an absolute path.
    DESK_APP: Path = "the installed endue";
    /// Which apps open in a window of their own: `on` for all, `off` for none, or app ids with
    /// commas between them.
    DESK_APP_WINDOWS: Text = "as each app says";
    /// The address of a brain that answers as Eris.
    DESK_BRAIN_URL: Text = "endue AI";
    /// The model Claude Code answers with.
    DESK_CLAUDE_MODEL: Text = "Claude Code's own";
    /// The Claude Code program.
    DESK_CLAUDE_PATH: Path = "the one on PATH";
    /// How hard Codex thinks before each answer: `minimal`, `low`, `medium`, `high` or `xhigh`;
    /// empty for Codex's own.
    DESK_CODEX_EFFORT: Text = "low";
    /// The model Codex answers with.
    DESK_CODEX_MODEL: Text = "Codex's own";
    /// The Codex program.
    DESK_CODEX_PATH: Path = "the one on PATH";
    /// With which of Eris's calls endue AI's model gives the words that end a request, so that it is
    /// not asked again for them: `check`, with her check of it (ADR 0993); `on`, with her last act too
    /// (ADR 0991); `off`, with none.
    DESK_ENDUE_CLOSING: Words["check", "on", "off"] = "check";
    /// How hard endue AI's Claude models think before each step Eris takes: harder is slower.
    DESK_ENDUE_EFFORT: Words["low", "medium", "high", "xhigh", "max"] = "the model's own";
    /// The key that calls Eris from any app, such as `Alt+Enter`.
    DESK_ERIS_SHORTCUT: Text = "the one in Settings";
    /// The address Ollama answers at.
    DESK_OLLAMA_URL: Text = "http://127.0.0.1:11434";
    /// The key that opens Search endue from any app, such as `CommandOrControl+Shift+Space`.
    DESK_PALETTE_SHORTCUT: Text = "the one in Settings";
    /// The endue checkout that `desk app test` runs an app's tests with.
    DESK_REPO: Path = "the checkout this program was built in";
    /// Starts endue in safe mode, with its own policy apps alone.
    DESK_SAFE: Flag;
    /// The socket that the desk and the `desk` command talk over.
    DESK_SOCKET: Path = "desk.sock in the data folder";
    /// Writes how long each part of the start took to `trace.json` in the data folder, for
    /// `desk doctor --trace`.
    DESK_TRACE: Flag;
    /// The token `endue run` and `just eval-eris endue` sign in with.
    ENDUE_BRAIN_TOKEN: Text;
    /// The address of the brain that `endue run` and `just eval-eris endue` ask.
    ENDUE_BRAIN_URL: Text = "that of DESK_BRAIN_URL";
}

variables! { Development, DEVELOPMENT:
    /// Prints each accessibility tree that a page sends.
    DESK_A11Y_DUMP: Flag;
    /// The folders whose apps are built in, in a development build.
    DESK_APP_DIRS: Path = "the package's own";
    /// The index of the app market a development build lists after `desk.market.indexes` (ADR 0836).
    DESK_APP_MARKET: Text = "none";
    /// The minisign public key that market signs with, or two with a comma between them. Without it
    /// the market is read as one that signs nothing.
    DESK_APP_MARKET_KEY: Text = "none";
    /// Tells a page its size again when it has not painted at it. Only a development build reads it.
    DESK_CATCH_UP: Words["on", "off"] = "on";
    /// Copies each picture of a page whole, and not only what changed in it.
    DESK_COPY_WHOLE: Flag;
    /// The folders of the apps to load, and to load again when they change, in a development build.
    DESK_DEV_APPS: Path;
    /// The address `examples/brain-echo` answers at.
    DESK_ECHO_URL: Text = "http://127.0.0.1:8787/v0";
    /// The address of endue ID's realm. Name it together with a platform that is not endue AI's own.
    DESK_ENDUE_AUTH_URL: Text = "https://auth.endue.ai/realms/endue";
    /// The address of endue AI's platform.
    DESK_ENDUE_PLATFORM_URL: Text = "https://platform.endue.ai";
    /// The endue ID access token that `just eval-eris endue-ai` and desk-platform's scoring examples
    /// ask endue AI with; `just signed-in` gives them one that stands for the person's own.
    DESK_ENDUE_TOKEN: Text;
    /// Which processes wait for every stage of Chromium's pipeline before they draw, in a
    /// development build.
    DESK_FULL_PIPELINE: Words["all", "renderers", "none"] = "none";
    /// The init.yaml the desk starts with.
    DESK_INIT: Path = "~/.desk/init.yaml";
    /// Where a build the OS keychain would ask the password of after every rebuild keeps its
    /// secrets (a development build, or a release built and signed on this computer): `file`
    /// (keychain.json in the data folder, so it never asks) or `os` (the OS keychain). A release
    /// signed with a certificate Apple issued always uses the OS keychain.
    DESK_KEYCHAIN: Words["file", "os"] = "file";
    /// The folder a development build keeps its login item in.
    DESK_LOGIN_ITEMS: Path;
    /// The file the surface probe writes Chromium's trace to.
    DESK_PROBE_TRACE: Path;
    /// What Chromium's trace of the surface probe holds.
    DESK_PROBE_TRACE_CATEGORIES: Text = "the frame pipeline";
    /// The port Chromium's DevTools answer on, in a development build.
    DESK_REMOTE_DEBUGGING_PORT: Number;
    /// The folder of the built web runtime, in a development build.
    DESK_SHELL_DIST: Path = "the package's own";
    /// The page the main window opens, in a development build.
    DESK_SHELL_URL: Text = "desk-app://app/index.html";
    /// Paints pages without textures that the GPU shares.
    DESK_SURFACE_SOFTWARE: Flag;
}

variables! { Build, BUILD:
    /// The folder Cargo builds in.
    CARGO_TARGET_DIR: Path = "target";
    /// The commit of this build.
    DESK_BUILD_COMMIT: Text;
    /// Builds an endue that only finds its files in its package.
    DESK_PACKAGED_SHELL: Flag;
    /// The public key this build checks its updates and its official apps' list with. A development
    /// build reads it as it runs.
    DESK_UPDATER_PUBKEY: Text;
    /// The address on this computer that this build updates from and reads its official apps' list
    /// at. A development build reads it as it runs.
    DESK_UPDATE_URL: Text = "endue's releases";
    /// The version of this build.
    DESK_VERSION: Text = "0.0.0";
}

variables! { Child, CHILD:
    /// The folder of the app whose tests run.
    DESK_APP_DIR: Path;
    /// The id of the native app that runs.
    DESK_APP_ID: Text;
    /// The file descriptor of a native app's connection to the bridge.
    DESK_BRIDGE_FD: Number;
    /// The file Windows opens or shows.
    DESK_OPEN_PATH: Path;
    /// What Windows searches its files for.
    DESK_SEARCH_QUERY: Text;
    /// When the desk started again because its page stopped painting, in seconds since 1970.
    DESK_STALL_RESTART: Number;
    /// The file descriptor of a native app's connection to its surface.
    DESK_SURFACE_FD: Number;
    /// The name of the port a native app sends its pictures to, on macOS.
    DESK_SURFACE_MACH_SERVICE: Text;
}
