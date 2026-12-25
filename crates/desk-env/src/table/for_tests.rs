//! The variables of the tests and the gates.

variables! { Tests, TESTS:
    /// The adapter the compositor's tests ask for.
    DESK_COMPOSITOR_ADAPTER: Words["software"] = "the system's first";
    /// Draws the desk off screen, without the machine's screen, pointer or keyboard.
    DESK_COMPOSITOR_HEADLESS: Flag;
    /// Fails the tests that need a GPU where there is none, rather than skip them.
    DESK_COMPOSITOR_REQUIRE_GPU: Flag;
    /// What a child of desk-core's tests does.
    DESK_CORE_TEST_CHILD: Text;
    /// The home folder of a child of desk-core's tests.
    DESK_CORE_TEST_HOME: Path;
    /// `1` crashes the desk once it is ready, to see its report.
    DESK_E2E_PANIC: Words["0", "1"] = "0";
    /// The file each frame's events are added to.
    DESK_FRAME_TRACE: Path;
    /// Has the child of the interrupted writes' test keep no history.
    DESK_INTERRUPT_BARE: Flag;
    /// The home folder of the child of the interrupted writes' test.
    DESK_INTERRUPT_HOME: Path;
    /// The model file desk-meaning's test of what a text means loads.
    DESK_MEANING_MODEL: Path;
    /// Puts no icon of the desk's in the menu bar or the system tray.
    DESK_NO_TRAY: Flag;
    /// The folder the performance gates' numbers are written to.
    DESK_PERF_OUT: Path;
    /// Set where the practice window's checks run on a display of their own, not the person's.
    DESK_PRACTICE_DISPLAY: Flag;
    /// Where the practice window opens, `120,90`: the test that has it set is the window itself.
    DESK_PRACTICE_WINDOW: Text;
    /// The folder of the test of the repository's new name.
    DESK_RENAME_SMOKE_DIR: Path = "a temporary one";
    /// Which step of the test of the repository's new name runs.
    DESK_RENAME_SMOKE_HOP: Words["old", "new", "both"] = "both";
    /// The script that publishes in the test of the repository's new name.
    DESK_RENAME_SMOKE_PUBLISHER: Path = "scripts/github-upgrade-path.mjs";
    /// Fails the shell's tests that need a built bundle where there is none, rather than skip them.
    DESK_SHELL_REQUIRE_PROBE: Flag;
    /// `1` lets the desk's socket grant, answer prompts and approve for the person.
    DESK_SOCKET_ANSWERS: Words["0", "1"] = "0";
    /// The speaker model's file the voice check's test on recorded voices loads.
    DESK_SPEAKER_MODEL: Path;
    /// The recorded voices that test runs on, laid out as the measurement's.
    DESK_SPEAKER_SET: Path;
    /// A `NAME=value` for the environment of a child of desk-sys's tests.
    DESK_SYS_TEST_ADD: Text;
    /// What a child of desk-sys's tests does.
    DESK_SYS_TEST_CHILD: Text;
    /// The folder a child of desk-sys's tests works in.
    DESK_SYS_TEST_DIR: Path;
    /// The host a child of desk-sys's tests asks.
    DESK_SYS_TEST_HOST: Text;
    /// Has a child of desk-sys's tests run its program in a terminal.
    DESK_SYS_TEST_IN_PTY: Flag;
    /// The program a child of desk-sys's tests runs.
    DESK_SYS_TEST_PROGRAM: Path;
    /// Has a child of desk-sys's locale tests run in a terminal.
    DESK_SYS_TEST_PTY: Flag;
    /// The `PATH` a child of desk-sys's tests gives its program.
    DESK_SYS_TEST_SPAWN_PATH: Path;
    /// A value that a child of desk-sys's tests prints.
    DESK_SYS_TEST_VALUE: Text;
    /// The data folder of the child of the shell's test of a panic in a callback.
    DESK_TEST_CALLBACK_PANIC: Path;
    /// The folder of recorded speech, `en/` and `ko/`, that desk-sys's test of hearing on Windows
    /// and Linux transcribes.
    DESK_TEST_HEARING_AUDIO: Path;
    /// whisper.cpp's `whisper-cli`, which desk-sys's test of hearing on Windows and Linux runs.
    DESK_TEST_HEARING_HELPER: Path;
    /// The whisper model desk-sys's test of hearing on Windows and Linux runs with.
    DESK_TEST_HEARING_MODEL: Path;
    /// The argument of the native app in desk-core's tests.
    DESK_TEST_NATIVE_ARGUMENT: Text;
    /// What the native app in desk-core's tests does.
    DESK_TEST_NATIVE_CASE: Text;
    /// The program of the native app in desk-core's tests.
    DESK_TEST_NATIVE_EXECUTABLE: Path;
    /// What the child of desk-boot's tests of its reports says.
    DESK_TEST_REPORTS: Text;
    /// The model file desk-turn's test of the end of a person's turn loads.
    DESK_TURN_MODEL: Path;
    /// Has desk-wm's test of the window list write the contract's vector.
    DESK_WRITE_VECTOR: Flag;
    /// The PostgreSQL database that the live tests use.
    ENDUE_DB_TEST_POSTGRES: Text;
    /// The PostgreSQL database that asks the live tests for a certificate.
    ENDUE_DB_TEST_POSTGRES_CLIENT_CERT: Text;
    /// The file of an authority that signed nothing the live tests connect to.
    ENDUE_DB_TEST_POSTGRES_OTHER_CA: Path;
    /// The PostgreSQL database that the live tests reach over TLS.
    ENDUE_DB_TEST_POSTGRES_TLS: Text;
    /// The SSH server that the live tests reach a database through.
    ENDUE_DB_TEST_SSH: Text;
    /// The file of the private key that SSH server accepts.
    ENDUE_DB_TEST_SSH_KEY: Path;
    /// The PostgreSQL database behind that SSH server.
    ENDUE_DB_TEST_SSH_POSTGRES: Text;
    /// `1` has a test keep a password in the person's macOS keychain.
    ENDUE_KEYCHAIN_TEST: Words["0", "1"] = "0";
    /// Has the child of desk-crash's test fail to write its report.
    ENDUE_TEST_CRASH_WRITE_FAILURE: Flag;
}
