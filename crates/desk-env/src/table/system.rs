//! The system's variables, and other programs' that the desk follows.

variables! { System, SYSTEM:
    /// The proxy for every address.
    ALL_PROXY: Text;
    /// The folder apps keep their data in, on Windows.
    APPDATA: Path;
    /// The AppImage endue runs from, on Linux.
    APPIMAGE: Path;
    /// The folder Claude Code keeps its files in.
    CLAUDE_CONFIG_DIR: Path = "~/.claude";
    /// The CA bundle explicitly selected for Codex.
    CODEX_CA_CERTIFICATE: Path;
    /// The folder Codex keeps its files in.
    CODEX_HOME: Path = "~/.codex";
    /// The computer's name, on Windows.
    COMPUTERNAME: Text;
    /// `1`, `true`, `yes` or `on` keeps endue from downloading Eris's voice.
    HF_HUB_OFFLINE: Text;
    /// The person's home folder.
    HOME: Path;
    /// The drive of the home folder on Windows, for an MCP server.
    HOMEDRIVE: Text;
    /// The home folder on its drive on Windows, for an MCP server.
    HOMEPATH: Path;
    /// The computer's name.
    HOSTNAME: Text;
    /// The proxy for `https` addresses.
    HTTPS_PROXY: Text;
    /// The proxy for `http` addresses.
    HTTP_PROXY: Text;
    /// The person's language, and the characters a terminal has.
    LANG: Text;
    /// The person's languages on Linux, with colons between them.
    LANGUAGE: Text;
    /// The person's language, before `LANG`.
    LC_ALL: Text;
    /// The characters a terminal has, before `LANG`.
    LC_CTYPE: Text;
    /// The person's language on Linux, before `LANG`.
    LC_MESSAGES: Text;
    /// The folder programs are installed in for one person, on Windows.
    LOCALAPPDATA: Path;
    /// The person's name on the computer, for an MCP server.
    LOGNAME: Text;
    /// The hosts that need no proxy, with commas between them.
    NO_PROXY: Text;
    /// The folders programs are looked for in.
    PATH: Path;
    /// The endings of a program's file, on Windows.
    PATHEXT: Text = ".COM;.EXE;.BAT;.CMD";
    /// The file PostgreSQL passwords are read from.
    PGPASSFILE: Path = "~/.pgpass";
    /// The computer's processor on Windows, for an MCP server.
    PROCESSOR_ARCHITECTURE: Text;
    /// The folder programs are installed in, on Windows.
    ProgramFiles: Path;
    /// The person's shell, for an MCP server.
    SHELL: Path;
    /// The SSH agent's socket.
    SSH_AUTH_SOCK: Path;
    /// The CA bundle selected for TLS clients.
    SSL_CERT_FILE: Path;
    /// The drive of Windows itself, for an MCP server.
    SYSTEMDRIVE: Text;
    /// The folder of Windows itself.
    SystemRoot: Path;
    /// The folder of temporary files on Windows, for an MCP server.
    TEMP: Path;
    /// The kind of terminal, for an MCP server.
    TERM: Text;
    /// The person's name on the computer, for an MCP server.
    USER: Text;
    /// The person's name on the computer on Windows, for an MCP server.
    USERNAME: Text;
    /// The person's home folder, on Windows.
    USERPROFILE: Path;
    /// The folder apps keep their settings in, on Linux.
    XDG_CONFIG_HOME: Path = "~/.config";
    /// The folder apps keep their data in, on Linux.
    XDG_DATA_HOME: Path = "~/.local/share";
    /// As `ALL_PROXY`, which it comes before.
    all_proxy: Text;
    /// As `HTTP_PROXY`, which it comes before.
    http_proxy: Text;
    /// As `HTTPS_PROXY`, which it comes before.
    https_proxy: Text;
    /// As `NO_PROXY`, which it comes before.
    no_proxy: Text;
}
