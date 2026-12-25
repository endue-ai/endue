//! Listing the command registry (ADR 0017): cmd.list, under a `cmd:invoke` scope that names which
//! commands to show, and the commands a caller's grants cover, as cmd.tools and desk.describe read
//! them. A person reads the list, so each command goes by its name in the desk's language.

use desk_bridge::{CmdListParams, CmdListResult, CommandInfo, Permission};

use crate::handler::{Answer, Core, json};
use crate::paths::star_match;
use crate::perm::Target;

impl Core {
    pub(crate) fn cmd_list(&self, caller: &str, params: CmdListParams) -> Answer {
        let scope = Permission::CmdInvoke(params.scope.clone());
        self.check(caller, &scope, &Target::None)?;
        let listed = self
            .registered()
            .into_iter()
            .filter(|c| params.scope.ids.iter().any(|p| star_match(p, &c.id)))
            .collect();
        let commands = self.named(listed);
        json(CmdListResult { commands })
    }

    /// The registered commands a `cmd:invoke` grant of the caller covers, in registration order,
    /// as cmd.list lists them. No grant is spent.
    pub(crate) fn commands_covered(&self, caller: &str) -> Vec<CommandInfo> {
        let registered = self.registered();
        let permissions = self.permissions();
        let covered = registered
            .into_iter()
            .filter(|c| {
                let scope = Permission::CmdInvoke(desk_bridge::CmdInvokePermission {
                    permission: Default::default(),
                    ids: vec![c.id.clone()],
                });
                let target = Target::CommandId(&c.id);
                permissions.authorize(caller, &scope, &target).is_ok()
            })
            .collect();
        drop(permissions);
        self.named(covered)
    }
}
