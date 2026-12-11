//! One confinement: a temporary folder of its own, a proxy when it may use the network, the sandbox
//! profile and, on macOS, the log monitor that hears its refusals. The caller starts its program with
//! `command` and adds `env`; dropping the confinement stops the proxy and the monitor and removes the
//! temporary folder.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::profile::{self, KEYCHAINS, Rules};
use crate::proxy::Proxy;
use crate::{Availability, OnRefusal, Policy, SANDBOX_EXEC, availability};

static NEXT: AtomicU64 = AtomicU64::new(0);

/// A confinement ready for one process (and its children).
pub struct Confinement {
    temp: PathBuf,
    profile: String,
    tag: String,
    proxy: Option<Proxy>,
    #[cfg(target_os = "macos")]
    _monitor: Option<crate::monitor::Monitor>,
}

impl Confinement {
    /// Prepare a confinement for `policy`; refusals go to `on_refusal`. `home` is the person's home
    /// folder, whose keychains are denied. `Unsupported` where this system cannot confine.
    pub fn start(policy: &Policy, home: &Path, on_refusal: OnRefusal) -> io::Result<Self> {
        if availability() == Availability::None {
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                Availability::None.describe(),
            ));
        }
        Self::prepare(policy, home, on_refusal)
    }

    /// `start` without asking whether the system can apply it: the profile and the proxy exist on
    /// every system, for tests.
    pub fn prepare(policy: &Policy, home: &Path, on_refusal: OnRefusal) -> io::Result<Self> {
        let n = NEXT.fetch_add(1, Ordering::SeqCst);
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        let tag = format!("desk-confine-{}-{n}-{stamp:x}", std::process::id());
        let temp = std::env::temp_dir().join(&tag);
        std::fs::create_dir_all(&temp)?;
        let temp = temp.canonicalize().unwrap_or(temp);
        let proxy = match &policy.hosts {
            Some(check) => Some(Proxy::start(check.clone(), on_refusal.clone())?),
            None => None,
        };
        let mut deny = vec![PathBuf::from("/Library/Keychains"), home.join(KEYCHAINS)];
        deny.extend(policy.deny.iter().cloned());
        let rules = Rules {
            read: policy.read.clone(),
            write: policy.write.clone(),
            runtime: policy.runtime.clone(),
            temp: temp.clone(),
            deny,
            proxy_port: proxy.as_ref().map(Proxy::port),
            tag: tag.clone(),
        };
        #[cfg(target_os = "macos")]
        let _monitor = crate::monitor::Monitor::start(&tag, on_refusal).ok();
        #[cfg(not(target_os = "macos"))]
        drop(on_refusal);
        Ok(Self {
            profile: profile::seatbelt(&rules),
            temp,
            tag,
            proxy,
            #[cfg(target_os = "macos")]
            _monitor,
        })
    }

    /// The program to start and its arguments: the sandbox runner with the profile, then `program`
    /// and `args`.
    pub fn command(&self, program: &Path, args: &[String]) -> (PathBuf, Vec<String>) {
        let mut all = vec![
            "-p".to_owned(),
            self.profile.clone(),
            program.to_string_lossy().into_owned(),
        ];
        all.extend(args.iter().cloned());
        (PathBuf::from(SANDBOX_EXEC), all)
    }

    /// Variables to add: its temporary folder and caches, and the proxy when it has one.
    pub fn env(&self) -> Vec<(String, String)> {
        let temp = self.temp.to_string_lossy().into_owned();
        let mut env = vec![
            ("TMPDIR".to_owned(), format!("{temp}/")),
            ("XDG_CACHE_HOME".to_owned(), format!("{temp}/cache")),
            ("npm_config_cache".to_owned(), format!("{temp}/npm")),
        ];
        if let Some(proxy) = &self.proxy {
            let url = proxy.url();
            for name in [
                "HTTP_PROXY",
                "HTTPS_PROXY",
                "ALL_PROXY",
                "http_proxy",
                "https_proxy",
                "all_proxy",
            ] {
                env.push((name.to_owned(), url.clone()));
            }
            env.push(("NO_PROXY".to_owned(), String::new()));
            // Node's own fetch reads the variables only when told to.
            env.push(("NODE_USE_ENV_PROXY".to_owned(), "1".to_owned()));
        }
        env
    }

    /// Its temporary folder.
    pub fn temp_dir(&self) -> &Path {
        &self.temp
    }

    /// The profile it runs under.
    pub fn profile(&self) -> &str {
        &self.profile
    }

    /// The tag on its refusals.
    pub fn tag(&self) -> &str {
        &self.tag
    }

    /// The proxy's port, when it may use the network.
    pub fn proxy_port(&self) -> Option<u16> {
        self.proxy.as_ref().map(Proxy::port)
    }
}

impl Drop for Confinement {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.temp);
    }
}
