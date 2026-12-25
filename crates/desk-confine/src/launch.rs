//! One confinement: a temporary folder of its own, a proxy when it may use the network, the sandbox
//! profile and, on macOS, the log monitor that hears its refusals. The caller starts its program with
//! `command` and adds `env`; dropping the confinement stops the proxy and the monitor and removes the
//! temporary folder.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::ears::Ears;
use crate::profile::{self, KEYCHAINS, Rules};
use crate::proxy::Proxy;
use crate::{Availability, OnRefusal, Policy, SANDBOX_EXEC, availability};

static NEXT: AtomicU64 = AtomicU64::new(0);

/// How long a confinement outlives its program (`linger`).
const LINGER: std::time::Duration = std::time::Duration::from_secs(2);

/// A confinement ready for one process (and its children).
pub struct Confinement {
    temp: PathBuf,
    profile: String,
    tag: String,
    proxy: Option<Proxy>,
    /// Its temporary folder stays when it is dropped: its program outlives the desk, or the next one
    /// goes on in it.
    persist: bool,
    /// It reaches local ports, past the proxy.
    local: bool,
    /// Who hears its refusals, when others share the reader; else it has one of its own.
    ears: Option<Arc<Ears>>,
    #[cfg(target_os = "macos")]
    _monitor: Option<crate::monitor::Monitor>,
}

/// A tag no other confinement has, of this process or another.
pub(crate) fn fresh_tag() -> String {
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("desk-confine-{}-{n}-{stamp:x}", std::process::id())
}

impl std::fmt::Debug for Confinement {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Confinement")
            .field("tag", &self.tag)
            .field("temp", &self.temp)
            .field("proxy_port", &self.proxy_port())
            .finish_non_exhaustive()
    }
}

impl Confinement {
    /// Prepare a confinement for `policy`; refusals go to `on_refusal`. `home` is the person's home
    /// folder, whose keychains are denied. `Unsupported` where this system cannot confine.
    pub fn start(policy: &Policy, home: &Path, on_refusal: OnRefusal) -> io::Result<Self> {
        Self::heard_by(policy, home, on_refusal, None)
    }

    /// `start` with the reader of its refusals shared with other confinements.
    pub fn heard_by(
        policy: &Policy,
        home: &Path,
        on_refusal: OnRefusal,
        ears: Option<&Arc<Ears>>,
    ) -> io::Result<Self> {
        if availability() == Availability::None {
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                Availability::None.describe(),
            ));
        }
        Self::prepared(policy, home, on_refusal, ears)
    }

    /// `start` without asking whether the system can apply it: the profile and the proxy exist on
    /// every system, for tests.
    pub fn prepare(policy: &Policy, home: &Path, on_refusal: OnRefusal) -> io::Result<Self> {
        Self::prepared(policy, home, on_refusal, None)
    }

    /// `prepare` with the reader of its refusals shared.
    pub fn prepare_heard(
        policy: &Policy,
        home: &Path,
        on_refusal: OnRefusal,
        ears: &Arc<Ears>,
    ) -> io::Result<Self> {
        Self::prepared(policy, home, on_refusal, Some(ears))
    }

    fn prepared(
        policy: &Policy,
        home: &Path,
        on_refusal: OnRefusal,
        ears: Option<&Arc<Ears>>,
    ) -> io::Result<Self> {
        let tag = match ears {
            Some(ears) => ears.hear(on_refusal.clone()),
            None => fresh_tag(),
        };
        let work = policy.work.clone();
        let temp = match &work {
            Some(work) => work.temp.clone(),
            None => std::env::temp_dir().join(&tag),
        };
        std::fs::create_dir_all(&temp)?;
        let temp = temp.canonicalize().unwrap_or(temp);
        let proxy = match &policy.hosts {
            Some(check) => Some(Proxy::start(check.clone(), on_refusal.clone())?),
            None => None,
        };
        let keychains = vec![PathBuf::from("/Library/Keychains"), home.join(KEYCHAINS)];
        let (mut deny, keychains) = if policy.keychain {
            (Vec::new(), keychains)
        } else {
            (keychains, Vec::new())
        };
        deny.extend(policy.deny.iter().cloned());
        let mut write = policy.write.clone();
        if policy.graphics {
            write.extend(metal_cache());
        }
        let rules = Rules {
            read: policy.read.clone(),
            write,
            runtime: policy.runtime.clone(),
            temp: temp.clone(),
            deny,
            proxy_port: proxy.as_ref().map(Proxy::port),
            tag: tag.clone(),
            services: policy.services.clone(),
            graphics: policy.graphics,
            keychains,
            own: policy.own.clone(),
            inside: policy.inside.clone(),
            keep: policy.keep.clone(),
            keep_ending: policy.keep_ending,
            work: work.clone(),
        };
        #[cfg(target_os = "macos")]
        let _monitor = ears.is_none().then(|| {
            let own = tag.clone();
            crate::monitor::Monitor::start(&tag, move |entry| {
                if let Some(refusal) = crate::refusals::parse(entry, &own) {
                    on_refusal(refusal);
                }
            })
            .ok()
        });
        #[cfg(target_os = "macos")]
        let _monitor = _monitor.flatten();
        #[cfg(not(target_os = "macos"))]
        drop(on_refusal);
        Ok(Self {
            profile: profile::seatbelt(&rules),
            temp,
            tag,
            proxy,
            persist: work.is_some(),
            local: work.is_some_and(|work| work.local),
            ears: ears.cloned(),
            #[cfg(target_os = "macos")]
            _monitor,
        })
    }

    /// Drop it a little later, on a thread of its own, so the refusals the system logs as its
    /// program ends are still heard (the log reaches the monitor after the program has ended).
    pub fn linger(self) {
        let _ = std::thread::Builder::new()
            .name("desk-confine-linger".to_owned())
            .spawn(move || {
                std::thread::sleep(LINGER);
                drop(self);
            });
    }

    /// Leave its temporary folder when it is dropped, for a program that outlives the desk (a local
    /// agent's run, ADR 0580): its proxy and monitor still end with it.
    pub fn persist(&mut self) {
        self.persist = true;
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
            let past = if self.local {
                "localhost,127.0.0.1,::1"
            } else {
                ""
            };
            for name in ["NO_PROXY", "no_proxy"] {
                env.push((name.to_owned(), past.to_owned()));
            }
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
        if let Some(ears) = &self.ears {
            ears.forget(&self.tag);
        }
        if !self.persist {
            let _ = std::fs::remove_dir_all(&self.temp);
        }
    }
}

/// Where Metal keeps the shaders it compiled for this user: `com.apple.metal` in the user's cache
/// folder, the `C` beside the temporary folder's `T` (`/var/folders/…/T`).
fn metal_cache() -> Option<String> {
    let temp = std::env::temp_dir();
    let temp = temp.canonicalize().unwrap_or(temp);
    let user = temp.parent().filter(|_| temp.ends_with("T"))?;
    Some(format!("{}/com.apple.metal/**", user.join("C").display()))
}
