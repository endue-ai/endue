//! The acts on the screen in one answer stand on one another (ADR 0899): a press on what a menu shows
//! is meant for the menu the act before it opened. Once one of them failed, changed nothing or may not
//! have gone through, the ones after it in the same answer are not run, and the brain is told so: it
//! looks, then goes on from what is there. What only reads, and what acts on anything but the screen,
//! runs as ever.

use serde_json::{Value, json};

/// The acts on the screen of one answer, as far as they came.
#[derive(Default)]
pub(super) struct Chain {
    /// What came of the act that broke it.
    broke: Option<&'static str>,
}

impl Chain {
    /// Another answer's calls begin: the brain knows what came of the ones before.
    pub(super) fn answered(&mut self) {
        self.broke = None;
    }

    /// The output of a call that is not run, when it is `on_screen` and the acts before it in its
    /// answer broke off; `None` for one that runs.
    pub(super) fn held(&self, on_screen: bool) -> Option<Value> {
        let broke = self.broke.filter(|_| on_screen)?;
        Some(json!({ "error": format!(
            "not run: an act before it in the same answer {broke}, and this one was meant for what it \
             would leave. Look at the screen, then go on from what is there."
        ) }))
    }

    /// A call that is `on_screen` or not came to `output`, and whether it `failed`.
    pub(super) fn ran(&mut self, on_screen: bool, output: &Value, failed: bool) {
        if !on_screen || self.broke.is_some() {
            return;
        }
        self.broke = match output.get("outcome").and_then(Value::as_str) {
            _ if failed => Some("failed"),
            Some("same") => Some("changed nothing"),
            Some("unsure") => Some("may not have gone through"),
            _ => None,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_act_that_failed_or_did_nothing_holds_the_ones_after_it() {
        let done = |outcome: &str| json!({ "summary": "click", "outcome": outcome });
        for (output, failed, says) in [
            (json!({ "error": "no" }), true, "failed"),
            (done("changed"), true, "failed"),
            (done("same"), false, "changed nothing"),
            (done("unsure"), false, "may not have gone through"),
        ] {
            let mut chain = Chain::default();
            assert!(chain.held(true).is_none());
            chain.ran(true, &output, failed);
            // Another that would have worked does not mend it.
            chain.ran(true, &done("changed"), false);
            let held = chain.held(true).unwrap().to_string();
            assert!(held.contains(says), "{held}");
            assert!(chain.held(false).is_none(), "a look, a mail");
            chain.answered();
            assert!(chain.held(true).is_none(), "another answer");
        }
    }

    #[test]
    fn what_worked_or_says_nothing_of_it_holds_nothing() {
        let mut chain = Chain::default();
        for output in [
            json!({ "outcome": "changed" }),
            // A copy, a move of the pointer: nothing to see.
            json!({ "summary": "press cmd+c" }),
            json!("typed"),
            json!(null),
        ] {
            chain.ran(true, &output, false);
            assert!(chain.held(true).is_none(), "{output}");
        }
        // A look that failed is no act on the screen.
        chain.ran(false, &json!({ "error": "no" }), true);
        assert!(chain.held(true).is_none());
    }
}
