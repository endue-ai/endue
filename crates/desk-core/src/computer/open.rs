//! computer.files.open (ADR 0477): a document opened in the app named, or in the default app for
//! its type. A program is refused before anything else: desk-computer's `check_document`, here
//! and again in `Control` just before the open. Then the app that will open it is found, whoever
//! acts must be able to read the file (an agent is asked for it as shell.open asks), and the act
//! goes through the pipeline (`act.rs`), whose card names the file and that app.
//! computer.pages.open (ADR 0986): a web page opened in the browser named, or in the computer's
//! default one. Only the web's own addresses go, checked the same twice.

use std::path::Path;

use desk_bridge::{
    ApprovalAction, ComputerFilesOpenParams, ComputerPagesOpenParams, ErrorCode, FsReadPermission,
    Permission,
};
use desk_computer::Action;
use desk_computer::open::{Open, check_document};
use desk_computer::visit::{Visit, check_page};

use super::{Act, Reach};
use crate::agents::agent_of;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::prompt_text::is_plain;

impl Core {
    pub(crate) fn computer_files_open(
        &self,
        caller: &str,
        params: ComputerFilesOpenParams,
    ) -> Answer {
        check_document(Path::new(&params.file)).map_err(sys_error)?;
        let reader = match (agent_of(caller), params.invocation_id.as_deref()) {
            (Some(_), _) => caller.to_owned(),
            (None, Some(invocation)) => self
                .cmd_agent(caller, invocation, None)?
                .map_or_else(|| caller.to_owned(), |agent| agent.caller),
            (None, None) => caller.to_owned(),
        };
        let read = Permission::FsRead(FsReadPermission {
            permission: Default::default(),
            paths: vec![params.file.clone()],
        });
        let file = self.authorize(&reader, &read, &params.file)?;
        check_document(&file).map_err(sys_error)?;
        let computer = self.computer.computer()?;
        let app = computer
            .opener(&file, params.app.as_deref())
            .map_err(sys_error)?;
        let method = ApprovalAction::ComputerFilesOpen;
        let reach = Reach::Named(app.bundle_id.clone(), app.name.clone());
        let actions = vec![Action::Open(Open { file, app })];
        let act = Act::new(method, actions, reach, params.scope, params.invocation_id);
        json(self.act_through(caller, act)?.0)
    }

    pub(crate) fn computer_pages_open(
        &self,
        caller: &str,
        params: ComputerPagesOpenParams,
    ) -> Answer {
        let url = params.url.to_string();
        check_page(&url).map_err(sys_error)?;
        if !is_plain(&url) {
            let why = "this is no web page's address: it has a character in it that does not show";
            return Err(error(ErrorCode::InvalidParams, why.to_owned()));
        }
        let computer = self.computer.computer()?;
        let browser = computer.browser(params.app.as_deref()).map_err(sys_error)?;
        let method = ApprovalAction::ComputerPagesOpen;
        let reach = Reach::Named(browser.bundle_id.clone(), browser.name.clone());
        let actions = vec![Action::Visit(Visit { url, browser })];
        let act = Act::new(method, actions, reach, params.scope, params.invocation_id);
        json(self.act_through(caller, act)?.0)
    }
}
