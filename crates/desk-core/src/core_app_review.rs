//! The review of an app Eris makes (#2016, ADR 0949). Before such an app reaches anything it
//! declares (the calendar, files the person picks, named hosts), the person answers one perm.prompt
//! for all of it: at its first request after each save, at an agent's first call of its commands,
//! or when Settings › Apps asks again (app.review). Allow grants each permission but the file
//! scopes, always; files come from its dialogs, for the session. Don't allow grants nothing and
//! takes back what an earlier Allow gave: its requests are refused `review-refused`, and so are an
//! agent's calls of its commands, until the next save or an Allow. The answers live in the apps
//! folder's `.reviews.json` with the permissions last allowed, so a review marks what is new; an
//! Allow stands only while the app holds what it granted.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, mpsc};

use desk_bridge::{
    AppReview, AppReviewParams, AppReviewResult, BridgeError, ErrorCode, GrantChange,
    GrantDuration, PermRequestResult, Permission, RefusalReason, ReviewedCommand,
    ReviewedPermission,
};
use serde::{Deserialize, Serialize};

use crate::agents::agent_of;
use crate::core_app_save::reach::reaches_out;
use crate::core_perm::refusal;
use crate::core_prompts::Outcome;
use crate::handler::{Answer, Core, denied, error, json};
use crate::perm::{Denied, Target};

/// The answers, in the apps folder; hidden, so the launcher and the market skip it.
pub(crate) const FILE: &str = ".reviews.json";
/// One write of the answers at a time.
static WRITING: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Said {
    Allowed,
    Refused,
}

/// What the person said of an app's version, and what they last allowed of any version.
#[derive(Default, Serialize, Deserialize)]
struct Record {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    said: Option<Said>,
    #[serde(default)]
    allowed: Vec<Permission>,
}

/// Whether `bytes` are the answers: a file that is not is kept as `.reviews.json.broken` when the
/// core takes the apps folder (ADR 0061), so the next answer does not replace it.
pub(crate) fn readable(bytes: &[u8]) -> bool {
    crate::state_file::json_as::<BTreeMap<String, Record>>(bytes)
}

/// Where an app stands with its review.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    /// Not an app Eris made, or one that declares nothing to review.
    Unreviewed,
    Waits,
    Allowed,
    Refused,
}

/// Whether `permission` is a file scope, which only the person's pick fills.
fn files(permission: &Permission) -> bool {
    matches!(permission, Permission::FsRead(_) | Permission::FsWrite(_))
}

impl Core {
    /// The permissions `app` declares, when it is an app Eris made.
    fn made_permissions(&self, app: &str) -> Option<Vec<Permission>> {
        self.local_folder_of(app)?;
        Some(self.registry().declared(app).unwrap_or_default().to_vec())
    }

    /// Whether `app`, an app Eris made, may reach outside what it keeps; None for any other app.
    pub(crate) fn made_reach(&self, app: &str) -> Option<bool> {
        self.made_permissions(app)
            .map(|declared| reaches_out(&declared))
    }

    pub(crate) fn standing(&self, app: &str) -> Standing {
        let declared = self.made_permissions(app).unwrap_or_default();
        if declared.is_empty() {
            return Standing::Unreviewed;
        }
        let holds = || {
            declared
                .iter()
                .filter(|p| !files(p))
                .all(|p| self.holds_always(app, p))
        };
        match self.reviews().remove(app).and_then(|r| r.said) {
            Some(Said::Refused) => Standing::Refused,
            Some(Said::Allowed) if holds() => Standing::Allowed,
            _ => Standing::Waits,
        }
    }

    fn holds_always(&self, app: &str, permission: &Permission) -> bool {
        let grants = self.permissions().grants(app);
        grants
            .iter()
            .any(|g| g.duration == GrantDuration::Always && g.permission == *permission)
    }

    /// The review of `app`: what it declares, each marked new against what was last allowed; the
    /// hosts where what it reads can go; and the commands of an app that reaches outside.
    fn review_of(&self, app: &str, declared: &[Permission]) -> AppReview {
        let before = self.reviews().remove(app).map(|r| r.allowed);
        let before = before.unwrap_or_default();
        let permissions = declared.iter().map(|p| ReviewedPermission {
            permission: p.clone(),
            new: !before.contains(p),
        });
        let reads = declared
            .iter()
            .any(|p| matches!(p, Permission::DataRead(_) | Permission::FsRead(_)));
        let hosts: Vec<String> = declared
            .iter()
            .filter_map(|p| match p {
                Permission::NetFetch(fetch) => Some(fetch.hosts.clone()),
                _ => None,
            })
            .flatten()
            .collect();
        let manifest = self.registry().get(app).and_then(|info| info.manifest);
        let commands = manifest.and_then(|m| m.contributes?.commands);
        let commands = commands
            .unwrap_or_default()
            .into_iter()
            .map(|c| ReviewedCommand {
                read_only: c.read_only == Some(true),
                id: c.id,
                title: c.title,
            });
        let commands: Vec<ReviewedCommand> = commands.collect();
        AppReview {
            permissions: permissions.collect(),
            hosts: (reads && !hosts.is_empty()).then_some(hosts),
            commands: (reaches_out(declared) && !commands.is_empty()).then_some(commands),
        }
    }

    /// perm.request of `caller`, when it is an app Eris made: what its review answers, or None for
    /// the request to go on as any other's (it holds what it asks, or does not declare it). Files
    /// are refused `chosen-only`; a review that waits is put in front of the person first.
    pub(crate) fn reviewed_request(
        &self,
        caller: &str,
        permission: &Permission,
    ) -> Result<Option<PermRequestResult>, BridgeError> {
        if self.made_permissions(caller).is_none() || self.undeclared(caller, permission) {
            return Ok(None);
        }
        let refused = |reason: Option<RefusalReason>| {
            self.refused(caller, permission, None, reason);
            Ok(Some(PermRequestResult {
                granted: false,
                grant: None,
                reason,
            }))
        };
        if files(permission) {
            return refused(Some(RefusalReason::ChosenOnly));
        }
        match self.standing(caller) {
            Standing::Unreviewed | Standing::Allowed => Ok(None),
            Standing::Refused => refused(Some(RefusalReason::ReviewRefused)),
            Standing::Waits if self.await_review(caller, permission)? => Ok(None),
            Standing::Waits => refused(None),
        }
    }

    /// dialog.open or dialog.save of `caller`, for `scope`, when it is an app Eris made: refused
    /// unless it declares files and the person allowed its review, which it waits for first.
    pub(crate) fn reviewed_files(
        &self,
        caller: &str,
        scope: &Permission,
    ) -> Result<(), BridgeError> {
        let Some(declared) = self.made_permissions(caller) else {
            return Ok(());
        };
        let refuse = |reason: String| {
            Err(denied(Denied {
                permission: scope.clone(),
                reason,
            }))
        };
        if !declared.iter().any(files) {
            return refuse(format!(
                "{caller} declares no files, so it shows no file dialog"
            ));
        }
        match self.standing(caller) {
            Standing::Allowed | Standing::Unreviewed => Ok(()),
            Standing::Refused => refuse(refusal(caller, Some(RefusalReason::ReviewRefused))),
            Standing::Waits if self.await_review(caller, scope)? => Ok(()),
            Standing::Waits => refuse(refusal(caller, None)),
        }
    }

    /// An agent's call of a command `provider` offers, when it is an app Eris made: refused while
    /// its review waits, which goes in front of the person, and after Don't allow.
    pub(crate) fn reviewed_call(
        &self,
        caller: &str,
        provider: &str,
        scope: &Permission,
    ) -> Result<(), BridgeError> {
        if agent_of(caller).is_none() {
            return Ok(());
        }
        let manifest = || self.registry().get(provider).and_then(|info| info.manifest);
        let name = || {
            manifest()
                .and_then(|m| m.name)
                .unwrap_or(provider.to_owned())
        };
        let words = match self.standing(provider) {
            Standing::Unreviewed | Standing::Allowed => return Ok(()),
            Standing::Waits => {
                self.raise_now(provider);
                "core.review.waits"
            }
            Standing::Refused => "core.review.refused",
        };
        Err(denied(Denied {
            permission: scope.clone(),
            reason: self.said(words, &[("app", &name())]),
        }))
    }

    /// Raise `caller`'s review for `permission` and wait for the person: whether they allowed it.
    fn await_review(&self, caller: &str, permission: &Permission) -> Result<bool, BridgeError> {
        let declared = self.made_permissions(caller).unwrap_or_default();
        let review = self.review_of(caller, &declared);
        let (reply, answered) = mpsc::channel();
        let outcome = match self.raise_review(caller, permission, review, Some(reply)) {
            Some(now) => now,
            None => self
                .while_asking(|| answered.recv())
                .unwrap_or(Outcome::Withdrawn),
        };
        match outcome {
            Outcome::Reviewed(allowed) => Ok(allowed),
            Outcome::Withdrawn => Err(error(
                ErrorCode::Cancelled,
                format!("{caller} stopped before the person answered"),
            )),
            // Nobody can be asked: nothing is said, so it asks again next time.
            _ => Ok(false),
        }
    }

    /// Put `app`'s review in front of the person, waiting for nobody: whether it is out.
    fn raise_now(&self, app: &str) -> bool {
        let declared = self.made_permissions(app).unwrap_or_default();
        let Some(first) = declared.first().cloned() else {
            return false;
        };
        let review = self.review_of(app, &declared);
        self.raise_review(app, &first, review, None).is_none()
    }

    /// app.review: `app`'s review in front of the person again, from Settings › Apps.
    pub(crate) fn app_review(&self, caller: &str, params: AppReviewParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        json(AppReviewResult {
            asked: self.raise_now(&params.app),
        })
    }

    /// The person answered `app`'s review: Allow grants each permission it declares but files,
    /// always, and keeps them as what was last allowed; Don't allow takes every grant back.
    pub(crate) fn review_answered(&self, app: &str, allowed: bool) {
        let declared = self.made_permissions(app).unwrap_or_default();
        if allowed {
            for permission in declared.iter().filter(|p| !files(p)) {
                if !self.holds_always(app, permission) {
                    self.grant_for(app, permission.clone(), GrantDuration::Always);
                }
            }
        } else {
            let held: Vec<String> = self
                .permissions()
                .grants(app)
                .into_iter()
                .map(|g| g.grant_id)
                .collect();
            for id in held {
                if self.permissions().revoke(app, &id) {
                    self.changed(app, &id, GrantChange::Revoked);
                }
            }
            self.lost_grant(app);
        }
        self.write_reviews(|all| {
            let record = all.entry(app.to_owned()).or_default();
            record.said = Some(if allowed {
                Said::Allowed
            } else {
                Said::Refused
            });
            if allowed {
                record.allowed = declared;
            }
        });
    }

    /// A new version of `app` was saved: its review waits again.
    pub(crate) fn review_reset(&self, app: &str) {
        self.write_reviews(|all| {
            if let Some(record) = all.get_mut(app) {
                record.said = None;
            }
        });
    }

    /// `app` was removed: what was said of it goes too.
    pub(crate) fn review_dropped(&self, app: &str) {
        self.write_reviews(|all| {
            all.remove(app);
        });
    }

    fn reviews_file(&self) -> Option<PathBuf> {
        self.market_dir().ok().map(|dir| dir.join(FILE))
    }

    fn reviews(&self) -> BTreeMap<String, Record> {
        let text = self
            .reviews_file()
            .and_then(|file| fs::read_to_string(file).ok());
        text.and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    fn write_reviews(&self, change: impl FnOnce(&mut BTreeMap<String, Record>)) {
        let Some(file) = self.reviews_file() else {
            return;
        };
        let _one = WRITING
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut all = self.reviews();
        change(&mut all);
        let written = serde_json::to_string_pretty(&all).map_err(std::io::Error::other);
        let next = file.with_extension("json.next");
        let kept = written
            .and_then(|text| fs::write(&next, text))
            .and_then(|()| fs::rename(&next, &file));
        if let Err(why) = kept {
            eprintln!("endue: the answers of app reviews stayed as they were: {why}");
        }
    }
}
