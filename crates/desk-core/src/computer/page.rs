//! computer.page: the text of the page an app shows (ADR 0898), whichever browser it is, for
//! "summarize this page" said over any of them. It is read as a tree is, so what a scope, the apps the
//! person keeps to themselves and the one window agents are kept to leave out is left out here too.
//! Asked with the desk itself in front, it is the page behind the desk.

use desk_bridge::{ComputerElementRef, ComputerPageParams, ComputerPageResult, MemoryStep};
use desk_computer::page;

use super::looks::Saw;
use super::{app_of, map};
use crate::eris_front::{in_front, page as address};
use crate::handler::{Answer, Core, json, sys_error};

/// The most characters answered, as many as of a Safari page (ADR 0765).
const MOST: usize = 20_000;

/// Eris's tool that reads one, and what an episode keeps in place of an answer made from it: like
/// Mail's and a Safari page's, its words stay out of memory (ADR 0765).
pub(crate) const PAGE_READ: &str = "endue.computer.page";
const UNKEPT: &str = "(answered from a page)";

/// What an episode keeps as the answer: nothing of it once the turn read a page.
pub(crate) fn kept_answer<'a>(answered: &'a str, steps: &[MemoryStep]) -> &'a str {
    if steps.iter().any(|step| step.command == PAGE_READ) {
        UNKEPT
    } else {
        answered
    }
}

impl Core {
    pub(crate) fn computer_page(&self, caller: &str, params: ComputerPageParams) -> Answer {
        let behind = || {
            let computer = self.computer.computer().ok()?;
            let (app, behind) = in_front(computer.as_ref())?;
            behind.then(|| ComputerElementRef {
                pid: i64::from(app.pid),
                path: Vec::new(),
                role: None,
                title: None,
                frame: None,
                checked: None,
                expanded: None,
            })
        };
        let root = params.root.or_else(behind);
        let (computer, root) = self.root(caller, &params.scope, root.as_ref())?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let computer = computer.as_ref();
        let read = page(computer, &root, MOST).map_err(sys_error)?;
        // The address is of the app's window in use: this page's when that is the window read.
        let front = computer.front(root.pid).unwrap_or_default();
        let url = front.url.filter(|_| front.title == read.window);
        self.looked(asker.as_ref(), computer, Saw::default());
        json(ComputerPageResult {
            pid: i64::from(root.pid),
            app: app_of(computer, root.pid)?.map(map::app),
            title: read.title.or(read.window),
            url: url.as_deref().and_then(address),
            text: read.text,
            cut: read.cut,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_s_words_stay_out_of_memory() {
        let step = |command: &str| MemoryStep {
            command: command.to_owned(),
            ok: true,
        };
        let looked = [step("endue.computer.look"), step(PAGE_READ)];
        assert_eq!(kept_answer("잔액은 0원이에요", &looked), UNKEPT);
        assert_eq!(
            kept_answer("메모를 열었어요", &looked[..1]),
            "메모를 열었어요"
        );
    }
}
