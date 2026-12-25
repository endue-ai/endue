//! Which files hold secrets, told by their names: environment files, private keys, saved logins and
//! cloud credentials. One table serves both who asks before reading such a file and the confinement
//! that keeps programs from it, so its patterns use only what both read (`.`, `[^/]`, `+`, `?`, `|`
//! and groups). A package manager's settings are secret only while they hold a token.

use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

/// What a path with a secret ends with, from a folder's start or a `/`.
const SECRET: [&str; 9] = [
    r"\.env(\.[^/]+)?",
    r"[^/]+\.env",
    r"id_(rsa|dsa|ecdsa|ed25519)(_sk)?",
    r"[^/]+\.(pem|key|p8|p12|pfx|jks|keystore|ppk|kdbx)",
    r"(\.netrc|_netrc|\.pgpass|\.pypirc|\.git-credentials|\.htpasswd|\.vault-token)",
    r"credentials(\.json|\.toml)?",
    r"(client_secret|service-account|service_account|application_default_credentials)[^/]*\.json",
    r"secrets\.(json|yml|yaml|toml)",
    r"(\.ssh|\.gnupg|\.aws|\.kube|\.docker/config\.json)(/.*)?",
];
/// Of those, what is written to be read: the example a project keeps beside its `.env`, certificates
/// that are no keys, and what is inside an installed package.
const OPEN: [&str; 4] = [
    r"\.env\.(example|sample|template|dist|defaults|schema)",
    r"(example|sample|template)\.env",
    r"(cacert|ca-bundle|ca|cert|chain|fullchain|roots?)\.pem",
    r"(node_modules|site-packages)/.+",
];
/// Settings that may hold a login among them.
const SETTINGS: [&str; 2] = [".npmrc", ".yarnrc.yml"];
/// How much of such a file is looked at.
const LOOKED: u64 = 64 * 1024;

static SECRETS: LazyLock<Option<Regex>> = LazyLock::new(|| table(&SECRET));
static OPENS: LazyLock<Option<Regex>> = LazyLock::new(|| table(&OPEN));
static TOKEN: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(r"(?mi)^[^#;\n]*(_authToken|_auth|_password|npmAuthToken|npmAuthIdent)\s*[=:]\s*\S")
        .ok()
});

fn table(patterns: &[&str]) -> Option<Regex> {
    Regex::new(&format!("(?i)(^|/)({})$", patterns.join("|"))).ok()
}

/// The patterns of the paths that hold secrets, and of those among them that do not, each for the end
/// of a path: what the confinement denies to programs.
pub fn secret_patterns() -> (&'static [&'static str], &'static [&'static str]) {
    (&SECRET, &OPEN)
}

/// Whether the file at `path` holds secrets, by its name or, for a package manager's settings, by a
/// token in it.
pub fn holds_secrets(path: &Path) -> bool {
    let name = path.file_name().map(|name| name.to_string_lossy());
    if let Some(name) = &name
        && SETTINGS.contains(&name.as_ref())
    {
        return holds_token(path);
    }
    let whole = path.to_string_lossy().replace('\\', "/");
    let is = |table: &LazyLock<Option<Regex>>| {
        table.as_ref().is_some_and(|table| table.is_match(&whole))
    };
    is(&SECRETS) && !is(&OPENS)
}

fn holds_token(path: &Path) -> bool {
    let mut text = Vec::new();
    let read = File::open(path).and_then(|file| file.take(LOOKED).read_to_end(&mut text));
    read.is_ok()
        && TOKEN
            .as_ref()
            .is_some_and(|token| token.is_match(&String::from_utf8_lossy(&text)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pattern_is_one() {
        assert!(SECRETS.is_some() && OPENS.is_some() && TOKEN.is_some());
    }

    #[test]
    fn files_with_secrets_are_known_by_name() {
        for path in [
            "/p/.env",
            ".env",
            "/p/.env.local",
            "/p/apps/web/.env.production",
            "/p/prod.env",
            "/p/deploy.pem",
            "/p/AuthKey_ABC.p8",
            "/p/id_ed25519",
            "/p/.netrc",
            "/p/credentials.json",
            "/h/.aws/credentials",
            "/h/.aws/config",
            "/h/.ssh/known_hosts",
            "/h/.docker/config.json",
            "/p/client_secret_123.json",
            "/p/config/secrets.yml",
            "C:\\p\\.env",
            "/p/.ENV",
        ] {
            assert!(holds_secrets(Path::new(path)), "{path}");
        }
    }

    #[test]
    fn code_about_secrets_and_examples_are_not_secret() {
        for path in [
            "/p/.env.example",
            "/p/.env.sample",
            "/p/example.env",
            "/p/src/env.ts",
            "/p/src/environment.rs",
            "/p/id_ed25519.pub",
            "/p/src/credentials.rs",
            "/p/src/secrets.rs",
            "/p/docs/secrets.md",
            "/p/key.ts",
            "/p/.envrc.md",
            "/p/keystore/mod.rs",
            "/p/package.json",
            "/p/.venv/lib/python3.12/site-packages/certifi/cacert.pem",
            "/p/node_modules/ws/test/fixtures/key.pem",
        ] {
            assert!(!holds_secrets(Path::new(path)), "{path}");
        }
    }

    #[test]
    fn package_settings_are_secret_while_they_hold_a_token() {
        let dir = tempfile::tempdir().unwrap();
        let npmrc = dir.path().join(".npmrc");
        std::fs::write(&npmrc, "engine-strict=true\n# _authToken=none\n").unwrap();
        assert!(!holds_secrets(&npmrc));
        std::fs::write(&npmrc, "//registry.npmjs.org/:_authToken=npm_abc\n").unwrap();
        assert!(holds_secrets(&npmrc));
        assert!(!holds_secrets(&dir.path().join("none/.npmrc")));
    }
}
