//! Keep the access check and the following private write on the same signed-in session.
use crate::{Platform, PlatformError, Result, Tokens};
use std::sync::Arc;

struct WorkSession {
    original: String,
    account: Arc<dyn Tokens>,
}
impl Tokens for WorkSession {
    fn token(&self) -> Option<String> {
        self.account.token().filter(|value| value == &self.original)
    }
    // A write reviewed by the previous session must never be replayed under fresh credentials.
    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}
impl Platform {
    pub(super) fn work_session(&self) -> Result<Self> {
        let original = self.tokens.token().ok_or_else(PlatformError::signed_out)?;
        let guard = Arc::new(WorkSession {
            original,
            account: Arc::clone(&self.tokens),
        });
        Ok(Self::new(self.base_url(), guard)?.with_timeout(self.timeout))
    }
}
