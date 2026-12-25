//! `Core::dispatch`: each bridge request to the method that serves it, after its params were read
//! into the generated types.

use desk_bridge::{BridgeRequest, Encoding, FsReadParams, Permission, RequestId};

use crate::core_fs::{list, read};
use crate::handler::{Answer, Core};
use crate::perm::Target;
use crate::studio::GoalAct;

impl Core {
    pub(crate) fn dispatch(&self, caller: &str, request: BridgeRequest) -> (RequestId, Answer) {
        use BridgeRequest as R;
        match request {
            R::FsRead(r) => {
                let FsReadParams {
                    path,
                    encoding,
                    offset,
                    length,
                    scope,
                    view,
                } = r.params;
                let scope = Permission::FsRead(scope);
                let answer = self
                    .check_view(caller, view.as_ref(), &scope, &Target::Path(&path))
                    .and_then(|_| self.authorize(caller, &scope, &path))
                    .and_then(|path| {
                        let encoding = encoding.unwrap_or(Encoding::Utf8);
                        read(&path, encoding, offset.unwrap_or(0), length)
                    });
                (r.id, answer)
            }
            R::FsList(r) => {
                let scope = Permission::FsRead(r.params.scope);
                let (view, path) = (r.params.view.as_ref(), &r.params.path);
                let answer = self
                    .check_view(caller, view, &scope, &Target::Path(path))
                    .and_then(|_| self.authorize(caller, &scope, path))
                    .and_then(|path| list(&path));
                (r.id, answer)
            }
            R::PermQuery(r) => (r.id, self.perm_query(caller, r.params)),
            R::PermRequest(r) => (r.id, self.perm_request(caller, r.params)),
            R::PermRevoke(r) => (r.id, self.perm_revoke(caller, r.params)),
            R::PermGrant(r) => (r.id, self.perm_grant(caller, r.params)),
            R::PermList(r) => (r.id, self.perm_list(caller, r.params)),
            R::PermAnswer(r) => (r.id, self.perm_answer(caller, r.params)),
            R::PermApprove(r) => (r.id, self.perm_approve(caller, r.params)),
            R::PermUndoApproval(r) => (r.id, self.perm_undo_approval(caller, r.params)),
            R::PermPending(r) => (r.id, self.perm_pending(caller, r.params)),
            R::AppList(r) => (r.id, self.app_list(caller, r.params)),
            R::AppSetEnabled(r) => (r.id, self.app_set_enabled(caller, r.params)),
            R::AppSave(r) => (r.id, self.app_save(caller, r.params)),
            R::AppSource(r) => (r.id, self.app_source(caller, r.params)),
            R::AppReview(r) => (r.id, self.app_review(caller, r.params)),
            R::AppBuild(r) => (r.id, self.app_build(caller, r.params)),
            R::AppBuildRead(r) => (r.id, self.app_build_read(caller, r.params)),
            R::AppBuildDrop(r) => (r.id, self.app_build_drop(caller, r.params)),
            R::AppTrial(r) => (r.id, self.app_trial(caller, r.params)),
            R::AppExport(r) => (r.id, self.app_export(caller, r.params)),
            R::AppSubmit(r) => (r.id, self.app_submit(caller, r.params)),
            R::MarketList(r) => (r.id, self.market_list(caller, r.params)),
            R::AppInstall(r) => (r.id, self.app_install(caller, r.params)),
            R::AppRemove(r) => (r.id, self.app_remove(caller, r.params)),
            R::AppRestore(r) => (r.id, self.app_restore(caller, r.params)),
            R::AppGoBack(r) => (r.id, self.app_go_back(caller, r.params)),
            R::AppSetUpdates(r) => (r.id, self.app_set_updates(caller, r.params)),
            R::MarketSearch(r) => (r.id, self.market_search(caller, r.params)),
            R::AppStats(r) => (r.id, self.app_stats(caller, r.params)),
            R::AppProcesses(r) => (r.id, self.app_processes(caller, r.params)),
            R::SearchReplace(r) => (r.id, self.search_replace(caller, r.params)),
            R::SearchQuery(r) => (r.id, self.search_query(caller, r.params)),
            R::SearchSystem(r) => (r.id, self.search_system(caller, r.params)),
            R::SearchOpen(r) => (r.id, self.search_open(caller, r.params)),
            R::StoreGet(r) => (r.id, self.store_get(caller, r.params)),
            R::StoreSet(r) => (r.id, self.store_set(caller, r.params)),
            R::BrainSay(r) => (r.id, self.brain_say(caller, r.params)),
            R::BrainAsk(r) => (r.id, self.brain_ask(caller, r.params)),
            R::BrainRun(r) => (r.id, self.brain_run(caller, r.params)),
            R::BrainStop(r) => (r.id, self.brain_stop(caller, r.params)),
            R::BrainForesee(r) => (r.id, self.brain_foresee(caller, r.params)),
            R::BrainHalt(r) => (r.id, self.brain_halt(caller, r.params)),
            R::BrainUndo(r) => (r.id, self.brain_undo(caller, r.params)),
            R::BrainActs(r) => (r.id, self.brain_acts(caller, r.params)),
            R::BrainAgentsList(r) => (r.id, self.brain_agents_list(caller, r.params)),
            R::BrainAgentsCard(r) => (r.id, self.brain_agents_card(caller, r.params)),
            R::BrainSpacesList(r) => (r.id, self.brain_spaces_list(caller, r.params)),
            R::BrainTasksList(r) => (r.id, self.brain_tasks_list(caller, r.params)),
            R::BrainStatus(r) => (r.id, self.brain_status(caller, r.params)),
            R::BrainConversationsList(r) => (r.id, self.conversations_list(caller, r.params)),
            R::BrainConversationsGet(r) => (r.id, self.conversations_get(caller, r.params)),
            R::BrainConversationsResume(r) => (r.id, self.conversations_resume(caller, r.params)),
            R::BrainConversationsNew(r) => (r.id, self.conversations_new(caller, r.params)),
            R::BrainConversationsDelete(r) => (r.id, self.conversations_delete(caller, r.params)),
            R::BrainConversationsExport(r) => (r.id, self.conversations_export(caller, r.params)),
            R::WorkGet(r) => (r.id, self.eris_work_get(caller, r.params)),
            R::WorkSet(r) => (r.id, self.eris_work_set(caller, r.params)),
            R::WorkClear(r) => (r.id, self.eris_work_clear(caller, r.params)),
            R::WorkStop(r) => (r.id, self.eris_work_stop(caller, r.params)),
            R::BrainDelegationsSave(r) => (r.id, self.delegations_save(caller, r.params)),
            R::BrainDelegationsList(r) => (r.id, self.delegations_list(caller, r.params)),
            R::BrainDelegationsClear(r) => (r.id, self.delegations_clear(caller, r.params)),
            R::BrainConnectionsList(r) => (r.id, self.brain_connections_list(caller, r.params)),
            R::BrainConnectionsSet(r) => (r.id, self.brain_connections_set(caller, r.params)),
            R::BrainConnectionsDelete(r) => (r.id, self.brain_connections_delete(caller, r.params)),
            R::BrainConnectionsCheck(r) => (r.id, self.brain_connections_check(caller, r.params)),
            R::BrainRevert(r) => (r.id, self.brain_revert(caller, r.params)),
            R::InitGet(r) => (r.id, self.init_get(caller)),
            R::UiNotify(r) => (r.id, self.notify(caller, r.params)),
            R::FsWrite(r) => (r.id, self.fs_write(caller, r.params)),
            R::FsWatch(r) => (r.id, self.fs_watch(caller, r.params)),
            R::FsUrl(r) => (r.id, self.fs_url(caller, r.params)),
            R::FsHistory(r) => (r.id, self.fs_history(caller, r.params)),
            R::FsRestore(r) => (r.id, self.fs_restore(caller, r.params)),
            r @ (R::FsStat(_) | R::FsMkdir(_) | R::FsRename(_) | R::FsCopy(_) | R::FsTrash(_)) => {
                self.fs_op(caller, r)
            }
            R::ProcSpawn(r) => (r.id, self.proc_spawn(caller, r.params)),
            R::ProcWrite(r) => (r.id, self.proc_write(caller, r.params)),
            R::ProcResize(r) => (r.id, self.proc_resize(caller, r.params)),
            R::ProcKill(r) => (r.id, self.proc_kill(caller, r.params)),
            R::NetFetch(r) => (r.id, self.net_fetch(caller, r.params)),
            R::NetConnect(r) => (r.id, self.net_connect(caller, r.params)),
            R::NetSend(r) => (r.id, self.net_send(caller, r.params)),
            R::NetClose(r) => (r.id, self.net_close(caller, r.params)),
            R::DbOpen(r) => (r.id, self.db_open(caller, r.params)),
            R::DbRun(r) => (r.id, self.db_run(caller, r.params)),
            R::DbScript(r) => (r.id, self.db_script(caller, r.params)),
            R::DbDescribe(r) => (r.id, self.db_describe(caller, r.params)),
            R::DbFetch(r) => (r.id, self.db_fetch(caller, r.params)),
            R::DbCopy(r) => (r.id, self.db_copy(caller, r.params)),
            R::DbCancel(r) => (r.id, self.db_cancel(caller, r.params)),
            R::DbClose(r) => (r.id, self.db_close(caller, r.params)),
            R::DbList(r) => (r.id, self.db_list(caller, r.params)),
            R::DbPasswordsSet(r) => (r.id, self.db_passwords_set(caller, r.params)),
            R::DbPasswordsDelete(r) => (r.id, self.db_passwords_delete(caller, r.params)),
            R::DbPasswordsList(r) => (r.id, self.db_passwords_list(caller, r.params)),
            R::DbHostKeysDelete(r) => (r.id, self.db_host_keys_delete(caller, r.params)),
            R::AudioCaptureStart(r) => (r.id, self.audio_capture_start(caller, r.params)),
            R::AudioCaptureStop(r) => (r.id, self.audio_capture_stop(caller, r.params)),
            R::AudioWakeLearn(r) => (r.id, self.audio_wake_learn(caller, r.params)),
            R::AudioWakeForget(r) => (r.id, self.audio_wake_forget(caller, r.params)),
            R::AudioSpeakerLearn(r) => (r.id, self.audio_speaker_learn(caller, r.params)),
            R::AudioSpeakerCheck(r) => (r.id, self.audio_speaker_check(caller, r.params)),
            R::AudioSpeakerForget(r) => (r.id, self.audio_speaker_forget(caller, r.params)),
            R::AudioTurnCheck(r) => (r.id, self.audio_turn_check(caller, r.params)),
            R::AudioPlay(r) => (r.id, self.audio_play(caller, r.params)),
            R::AudioHush(r) => (r.id, self.audio_hush(caller, r.params)),
            R::UiSurfaceOpen(r) => (r.id, self.surface_open(caller, r.params)),
            R::UiSurfaceClose(r) => (r.id, self.surface_close(caller, r.params)),
            R::UiSurfaceSnapshot(r) => (r.id, self.surface_snapshot(caller, r.params)),
            R::CmdRegister(r) => (r.id, self.cmd_register(caller, r.params)),
            R::CmdUnregister(r) => (r.id, self.cmd_unregister(caller, r.params)),
            R::CmdList(r) => (r.id, self.cmd_list(caller, r.params)),
            R::CmdInvoke(r) => (r.id, self.cmd_invoke(caller, r.params)),
            R::CmdAnswer(r) => (r.id, self.cmd_answer(caller, r.params)),
            R::CmdTools(r) => (r.id, self.cmd_tools(caller, r.params)),
            R::CmdRecent(r) => (r.id, self.cmd_recent(caller, r.params)),
            R::CmdUndo(r) => (r.id, self.cmd_undo(caller, r.params)),
            R::CmdRedo(r) => (r.id, self.cmd_redo(caller, r.params)),
            R::SettingsGet(r) => (r.id, self.settings_get(caller, r.params)),
            R::SettingsSet(r) => (r.id, self.settings_set(caller, r.params)),
            R::SettingsList(r) => (r.id, self.settings_list(caller, r.params)),
            R::LogWrite(r) => (r.id, self.log_write(caller, r.params)),
            R::LogTail(r) => (r.id, self.log_tail(caller, r.params)),
            R::EventsSubscribe(r) => (r.id, self.events_subscribe(caller, r.params)),
            R::EventsUnsubscribe(r) => (r.id, self.events_unsubscribe(caller, r.params)),
            R::DataQuery(r) => (r.id, self.data_query(caller, r.params)),
            R::DataGet(r) => (r.id, self.data_get(caller, r.params)),
            R::DataSubscribe(r) => (r.id, self.data_subscribe(caller, r.params)),
            R::DataUnsubscribe(r) => (r.id, self.data_unsubscribe(caller, r.params)),
            R::ConnectorList(r) => (r.id, self.connector_list(caller, r.params)),
            R::ConnectorConnect(r) => (r.id, self.connector_connect(caller, r.params)),
            R::ConnectorDisconnect(r) => (r.id, self.connector_disconnect(caller, r.params)),
            R::ConnectorSyncNow(r) => (r.id, self.connector_sync(caller, r.params)),
            R::ViewList(r) => (r.id, self.view_list(caller, r.params)),
            R::ViewGet(r) => (r.id, self.view_get(caller, r.params)),
            R::ViewSave(r) => (r.id, self.view_save(caller, r.params)),
            R::ViewRemove(r) => (r.id, self.view_remove(caller, r.params)),
            R::CatalogGet(r) => (r.id, self.catalog_get(caller)),
            R::ShellOpen(r) => (r.id, self.shell_open(caller, r.params)),
            R::UpdateStatus(r) => (r.id, self.update_status(caller, r.params)),
            R::UpdateCheck(r) => (r.id, self.update_check(caller, r.params)),
            R::UpdateDownload(r) => (r.id, self.update_download(caller, r.params)),
            R::UpdateApply(r) => (r.id, self.update_apply(caller, r.params)),
            R::UpdateSetChannel(r) => (r.id, self.update_set_channel(caller, r.params)),
            R::AccountStatus(r) => (r.id, self.account_status(caller, r.params)),
            R::AccountSignIn(r) => (r.id, self.account_sign_in(caller, r.params)),
            R::AccountSignOut(r) => (r.id, self.account_sign_out(caller, r.params)),
            R::AccountSettingsGet(r) => (r.id, self.account_settings_get(caller, r.params)),
            R::AccountSettingsUpdate(r) => (r.id, self.account_settings_update(caller, r.params)),
            R::AccountConnectorsStatus(r) => {
                (r.id, self.account_connectors_status(caller, r.params))
            }
            R::AccountConnectorsEnable(r) => {
                (r.id, self.account_connectors_enable(caller, r.params))
            }
            R::AccountConnectorsDisable(r) => {
                (r.id, self.account_connectors_disable(caller, r.params))
            }
            R::AgentsList(r) => (r.id, self.agents_list(caller, r.params)),
            R::AgentsSessions(r) => (r.id, self.agents_sessions(caller, r.params)),
            R::AgentsTranscript(r) => (r.id, self.agents_transcript(caller, r.params)),
            R::AgentsImport(r) => (r.id, self.agents_import(caller, r.params)),
            R::AgentsArchive(r) => (r.id, self.agents_archive(caller, r.params)),
            R::AgentsModels(r) => (r.id, self.agents_models(caller, r.params)),
            R::AgentsProjectFiles(r) => (r.id, self.agents_project_files(caller, r.params)),
            R::AgentsAsk(r) => (r.id, self.agents_ask(caller, r.params)),
            R::AgentsRuns(r) => (r.id, self.agents_runs(caller, r.params)),
            R::AgentsStop(r) => (r.id, self.agents_stop(caller, r.params)),
            R::AgentsAccounts(r) => (r.id, self.agents_accounts(caller, r.params)),
            R::AgentsAccountsLabel(r) => (r.id, self.agents_accounts_label(caller, r.params)),
            R::AgentsUsage(r) => (r.id, self.agents_usage(caller, r.params)),
            R::AgentsLimits(r) => (r.id, self.agents_limits(caller, r.params)),
            R::AgentsReporterPlan(r) => (r.id, self.agents_reporter_plan(caller, r.params)),
            R::AgentsReporterInstall(r) => (r.id, self.agents_reporter_install(caller, r.params)),
            R::AgentsReporterRemove(r) => (r.id, self.agents_reporter_remove(caller, r.params)),
            R::MemoryList(r) => (r.id, self.memory_list(caller, r.params)),
            R::MemoryGet(r) => (r.id, self.memory_get(caller, r.params)),
            R::MemoryRemember(r) => (r.id, self.memory_remember(caller, r.params)),
            R::MemoryForget(r) => (r.id, self.memory_forget(caller, r.params)),
            R::MemorySearch(r) => (r.id, self.memory_search(caller, r.params)),
            R::MemoryLessonsList(r) => (r.id, self.memory_lessons_list(caller, r.params)),
            R::MemoryLessonsForget(r) => (r.id, self.memory_lessons_forget(caller, r.params)),
            R::AgentList(r) => (r.id, self.agent_list(caller, r.params)),
            R::AgentCancel(r) => (r.id, self.agent_cancel(caller, r.params)),
            R::AgentReport(r) => (r.id, self.agent_report(caller, r.params)),
            R::ThemeSave(r) => (r.id, self.theme_save(caller, r.params)),
            R::ThemeImport(r) => (r.id, self.theme_import(caller, r.params)),
            R::ThemeExport(r) => (r.id, self.theme_export(caller, r.params)),
            R::ThemeRemove(r) => (r.id, self.theme_remove(caller, r.params)),
            R::ThemeMarketList(r) => (r.id, self.theme_market_list(caller, r.params)),
            R::ThemeMarketFetch(r) => (r.id, self.theme_market_fetch(caller, r.params)),
            R::ThemeTokens(r) => (r.id, self.theme_tokens_set(caller, r.params)),
            R::StudioAgentsList(r) => (r.id, self.studio_agents_list(caller, r.params)),
            R::StudioAgentsGet(r) => (r.id, self.studio_agents_get(caller, r.params)),
            R::StudioAgentsCreate(r) => (r.id, self.studio_agents_create(caller, r.params)),
            R::StudioAgentsUpdate(r) => (r.id, self.studio_agents_update(caller, r.params)),
            R::StudioAgentsSetStatus(r) => (r.id, self.studio_agents_set_status(caller, r.params)),
            R::StudioAgentsRemove(r) => (r.id, self.studio_agents_remove(caller, r.params)),
            R::StudioAgentsFacets(r) => (r.id, self.studio_agents_facets(caller, r.params)),
            R::StudioAgentsPicture(r) => (r.id, self.studio_agents_picture(caller, r.params)),
            R::StudioAgentsPromptUpdate(r) => (r.id, self.studio_prompt_update(caller, r.params)),
            R::StudioCatalogList(r) => (r.id, self.studio_catalog_list(caller, r.params)),
            R::StudioCatalogRecommend(r) => (r.id, self.studio_catalog_recommend(caller, r.params)),
            R::StudioCatalogUse(r) => (r.id, self.studio_catalog_use(caller, r.params)),
            R::StudioConversationsList(r) => {
                (r.id, self.studio_conversations_list(caller, r.params))
            }
            R::StudioChatAsk(r) => (r.id, self.studio_chat_ask(caller, r.params)),
            R::StudioTopicsList(r) => (r.id, self.studio_topics_list(caller, r.params)),
            R::StudioRoutinesList(r) => (r.id, self.studio_routines_list(caller, r.params)),
            R::StudioRoutinesUpdate(r) => (r.id, self.studio_routines_update(caller, r.params)),
            R::StudioRoutinesRun(r) => (r.id, self.studio_routines_run(caller, r.params)),
            R::StudioRoutinesRemove(r) => (r.id, self.studio_routines_remove(caller, r.params)),
            R::StudioMessagesList(r) => (r.id, self.studio_messages_list(caller, r.params)),
            R::StudioChatSend(r) => (r.id, self.studio_chat_send(caller, r.params)),
            R::StudioChatAttach(r) => (r.id, self.studio_chat_attach(caller, r.params)),
            R::StudioChatStop(r) => (r.id, self.studio_chat_stop(caller, r.params)),
            R::StudioChatAnswer(r) => (r.id, self.studio_chat_answer(caller, r.params)),
            R::StudioAgentsModels(r) => (r.id, self.studio_agents_models(caller, r.params)),
            R::StudioConversationsApproval(r) => {
                (r.id, self.studio_conversations_approval(caller, r.params))
            }
            R::StudioTopicsCreate(r) => (r.id, self.studio_topics_create(caller, r.params)),
            R::StudioConversationsUpdate(r) => {
                (r.id, self.studio_conversations_update(caller, r.params))
            }
            R::StudioMemoriesList(r) => (r.id, self.studio_memories_list(caller, r.params)),
            R::StudioMemoriesCreate(r) => (r.id, self.studio_memories_create(caller, r.params)),
            R::StudioMemoriesUpdate(r) => (r.id, self.studio_memories_update(caller, r.params)),
            R::StudioMemoriesRemove(r) => (r.id, self.studio_memories_remove(caller, r.params)),
            R::StudioMemoriesTransition(r) => {
                (r.id, self.studio_memories_transition(caller, r.params))
            }
            R::StudioAgentsTrait(r) => (r.id, self.studio_agents_trait(caller, r.params)),
            R::StudioSkillsUpdate(r) => (r.id, self.studio_skills_update(caller, r.params)),
            R::StudioSkillsRemove(r) => (r.id, self.studio_skills_remove(caller, r.params)),
            R::StudioSkillsInstalled(r) => (r.id, self.studio_skills_installed(caller, r.params)),
            R::StudioSkillsAdd(r) => (r.id, self.studio_skills_add(caller, r.params)),
            R::StudioConnectorsUpdate(r) => (r.id, self.studio_connectors_update(caller, r.params)),
            R::StudioConnectorsRemove(r) => (r.id, self.studio_connectors_remove(caller, r.params)),
            R::StudioConnectionsList(r) => (r.id, self.studio_connections_list(caller, r.params)),
            R::StudioConnectorsAdd(r) => (r.id, self.studio_connectors_add(caller, r.params)),
            R::StudioDevicesDefault(r) => (r.id, self.studio_devices_default(caller, r.params)),
            R::StudioDevicesRemove(r) => (r.id, self.studio_devices_remove(caller, r.params)),
            R::StudioKnowledgeList(r) => (r.id, self.studio_knowledge_list(caller, r.params)),
            R::StudioKnowledgeAdd(r) => (r.id, self.studio_knowledge_add(caller, r.params)),
            R::StudioKnowledgeSave(r) => (r.id, self.studio_knowledge_save(caller, r.params)),
            R::StudioKnowledgeUpdate(r) => (r.id, self.studio_knowledge_update(caller, r.params)),
            R::StudioKnowledgeRemove(r) => (r.id, self.studio_knowledge_remove(caller, r.params)),
            R::StudioKnowledgeRead(r) => (r.id, self.studio_knowledge_read(caller, r.params)),
            R::StudioChannelsUpdate(r) => (r.id, self.studio_channels_update(caller, r.params)),
            R::StudioChannelsRemove(r) => (r.id, self.studio_channels_remove(caller, r.params)),
            R::StudioKeysCreate(r) => (r.id, self.studio_keys_create(caller, r.params)),
            R::StudioKeysRevoke(r) => (r.id, self.studio_keys_revoke(caller, r.params)),
            R::StudioOutputsList(r) => (r.id, self.studio_outputs_list(caller, r.params)),
            R::StudioAgentsWallpaper(r) => (r.id, self.studio_agents_wallpaper(caller, r.params)),
            R::StudioGoalsJobs(r) => (r.id, self.studio_goals_jobs(caller, r.params)),
            R::StudioGoalsDraft(r) => (r.id, self.studio_goals_draft(caller, r.params)),
            R::StudioGoalsJob(r) => (r.id, self.studio_goals_job(caller, r.params, GoalAct::Read)),
            R::StudioGoalsCancel(r) => (
                r.id,
                self.studio_goals_job(caller, r.params, GoalAct::Cancel),
            ),
            R::StudioGoalsAck(r) => (r.id, self.studio_goals_job(caller, r.params, GoalAct::Ack)),
            R::StudioGoalsDefinition(r) => (r.id, self.studio_goals_definition(caller, r.params)),
            R::StudioGoalsDecide(r) => (r.id, self.studio_goals_decide(caller, r.params)),
            R::StudioMessagesFind(r) => (r.id, self.studio_messages_find(caller, r.params)),
            R::StudioMessagesPin(r) => (r.id, self.studio_messages_pin(caller, r.params)),
            R::StudioMessagesPins(r) => (r.id, self.studio_messages_pins(caller, r.params)),
            R::StudioMessagesRewind(r) => (r.id, self.studio_messages_rewind(caller, r.params)),
            R::StudioSkillsCommands(r) => (r.id, self.studio_skills_commands(caller, r.params)),
            R::StudioConversationsRead(r) => {
                (r.id, self.studio_conversations_read(caller, r.params))
            }
            R::StudioWorkAccess(r) => (r.id, self.work_access(caller, r.params)),
            R::StudioWorkList(r) => (r.id, self.work_list(caller, r.params)),
            R::StudioWorkGet(r) => (r.id, self.work_get(caller, r.params)),
            R::StudioWorkCreate(r) => (r.id, self.work_create(caller, r.params)),
            R::StudioWorkStart(r) => (r.id, self.work_start(caller, r.params)),
            R::StudioWorkRun(r) => (r.id, self.work_run(caller, r.params)),
            R::StudioWorkCommand(r) => (r.id, self.work_command(caller, r.params)),
            R::StudioWorkCost(r) => (r.id, self.work_cost(caller, r.params)),
            R::StudioWorkHistory(r) => (r.id, self.work_history(caller, r.params)),
            R::StudioWorkAttention(r) => (r.id, self.work_attention(caller, r.params)),
            R::StudioWorkResolve(r) => (r.id, self.work_resolve(caller, r.params)),
            R::StudioWorkResults(r) => (r.id, self.work_results(caller, r.params)),
            R::StudioWorkResult(r) => (r.id, self.work_result(caller, r.params)),
            R::StudioWorkVersion(r) => (r.id, self.work_version(caller, r.params)),
            R::StudioWorkAccept(r) => (r.id, self.work_accept(caller, r.params)),
            R::StudioWorkClear(r) => (r.id, self.work_clear(caller, r.params)),
            R::StudioWorkAnalytics(r) => (r.id, self.work_analytics(caller, r.params)),
            R::StudioWorkAudit(r) => (r.id, self.work_audit(caller, r.params)),
            R::StudioProjectsList(r) => (r.id, self.projects_list(caller, r.params)),
            R::StudioProjectsGet(r) => (r.id, self.projects_get(caller, r.params)),
            R::StudioProjectsCreate(r) => (r.id, self.projects_create(caller, r.params)),
            R::StudioProjectsUpdate(r) => (r.id, self.projects_update(caller, r.params)),
            R::StudioProjectsClose(r) => (r.id, self.projects_close(caller, r.params)),
            R::StudioProjectsTickets(r) => (r.id, self.projects_tickets(caller, r.params)),
            R::StudioProjectsTicket(r) => (r.id, self.projects_ticket(caller, r.params)),
            R::StudioProjectsCreateTicket(r) => {
                (r.id, self.projects_create_ticket(caller, r.params))
            }
            R::StudioProjectsStartTicket(r) => (r.id, self.projects_start_ticket(caller, r.params)),
            R::StudioProjectsCloseTicket(r) => (r.id, self.projects_close_ticket(caller, r.params)),
            R::StudioProjectsAssignTicket(r) => {
                (r.id, self.projects_assign_ticket(caller, r.params))
            }
            R::StudioProjectsEvents(r) => (r.id, self.projects_events(caller, r.params)),
            R::StudioProjectsQueue(r) => (r.id, self.projects_queue(caller, r.params)),
            R::StudioProjectsSetQueue(r) => (r.id, self.projects_set_queue(caller, r.params)),
            R::StudioProjectsSetPlan(r) => (r.id, self.projects_set_plan(caller, r.params)),
            R::StudioProjectsDispute(r) => (r.id, self.projects_dispute(caller, r.params)),
            R::StudioLobbyView(r) => (r.id, self.lobby_view(caller, r.params)),
            R::StudioLobbyPost(r) => (r.id, self.lobby_post(caller, r.params)),
            R::StudioLobbyRead(r) => (r.id, self.lobby_read(caller, r.params)),
            R::StudioWallList(r) => (r.id, self.wall_list(caller, r.params)),
            R::StudioWallPost(r) => (r.id, self.wall_post(caller, r.params)),
            R::StudioWallModerate(r) => (r.id, self.wall_moderate(caller, r.params)),
            R::StudioWallRemove(r) => (r.id, self.wall_remove(caller, r.params)),
            R::StudioDocumentsPeople(r) => (r.id, self.documents_people(caller, r.params)),
            R::StudioDocumentsList(r) => (r.id, self.documents_list(caller, r.params)),
            R::StudioDocumentsGet(r) => (r.id, self.documents_get(caller, r.params)),
            R::StudioDocumentsCreate(r) => (r.id, self.documents_create(caller, r.params)),
            R::StudioDocumentsEdit(r) => (r.id, self.documents_edit(caller, r.params)),
            R::StudioDocumentsSettings(r) => (r.id, self.documents_settings(caller, r.params)),
            R::StudioDocumentsHistory(r) => (r.id, self.documents_history(caller, r.params)),
            R::StudioDocumentsRevision(r) => (r.id, self.documents_revision(caller, r.params)),
            R::StudioDocumentsRestoreRevision(r) => {
                (r.id, self.documents_restore_revision(caller, r.params))
            }
            R::StudioDocumentsArchive(r) => (r.id, self.documents_archive(caller, r.params)),
            R::StudioDocumentsRestore(r) => (r.id, self.documents_restore(caller, r.params)),
            R::StudioDocumentsRemove(r) => (r.id, self.documents_remove(caller, r.params)),
            R::StudioSpacesUpdate(r) => (r.id, self.studio_spaces_update(caller, r.params)),
            R::StudioSpacesArchive(r) => (
                r.id,
                self.studio_spaces_archive(caller, r.params.scope, &r.params.space_id, true),
            ),
            R::StudioSpacesRestore(r) => (
                r.id,
                self.studio_spaces_archive(caller, r.params.scope, &r.params.space_id, false),
            ),
            R::StudioSpacesCreate(r) => (r.id, self.studio_spaces_create(caller, r.params)),
            R::StudioSpacesList(r) => (r.id, self.studio_spaces_list(caller, r.params)),
            R::StudioSpacesGet(r) => (r.id, self.studio_spaces_get(caller, r.params)),
            r @ (R::ComputerPermissionsStatus(_)
            | R::ComputerPermissionsRequest(_)
            | R::ComputerPermissionsOpen(_)
            | R::ComputerScreenshot(_)
            | R::ComputerWindows(_)
            | R::ComputerAppsList(_)
            | R::ComputerAppsUsage(_)
            | R::ComputerAppsLaunch(_)
            | R::ComputerAppsActivate(_)
            | R::ComputerAppsHide(_)
            | R::ComputerAppsQuit(_)
            | R::ComputerVolumesList(_)
            | R::ComputerReplaysList(_)
            | R::ComputerReplaysGet(_)
            | R::ComputerReplaysFrame(_)
            | R::ComputerReplaysExport(_)
            | R::ComputerReplaysForget(_)
            | R::ComputerVolumesEject(_)
            | R::ComputerTrashEmpty(_)
            | R::ComputerAxTree(_)
            | R::ComputerAxFind(_)
            | R::ComputerPoint(_)
            | R::ComputerPointClear(_)
            | R::ComputerAxPerform(_)
            | R::ComputerAxSet(_)
            | R::ComputerInputClick(_)
            | R::ComputerInputMove(_)
            | R::ComputerInputDrag(_)
            | R::ComputerInputScroll(_)
            | R::ComputerInputType(_)
            | R::ComputerInputKeys(_)
            | R::ComputerVerbs(_)
            | R::ComputerDo(_)
            | R::ComputerWindowsAct(_)
            | R::ComputerPlan(_)
            | R::ComputerFilesOpen(_)
            | R::ComputerPagesOpen(_)
            | R::ComputerScreenText(_)
            | R::ComputerPage(_)
            | R::ComputerAppsInstalled(_)
            | R::ComputerAppsIcons(_)
            | R::ComputerOnly(_)
            | R::ComputerCheck(_)
            | R::ComputerChoose(_)
            | R::ComputerStop(_)) => self.computer_call(caller, r),
            R::ComputerStepsTrail(r) => (r.id, self.computer_steps_trail(caller, r.params)),
            R::ComputerStepsRun(r) => (r.id, self.computer_steps_run(caller, r.params)),
            R::ComputerWatchStart(r) => (r.id, self.computer_watch_start(caller, r.params)),
            R::ComputerWatchStop(r) => (r.id, self.computer_watch_stop(caller, r.params)),
            R::WebOpen(r) => (r.id, self.web_open(caller, r.params)),
            R::WebPlace(r) => (r.id, self.web_place(caller, r.params)),
            R::WebLoad(r) => (r.id, self.web_load(caller, r.params)),
            R::WebGo(r) => (r.id, self.web_go(caller, r.params)),
            R::WebFocus(r) => (r.id, self.web_focus(caller, r.params)),
            R::WebClose(r) => (r.id, self.web_close(caller, r.params)),
            R::WebRead(r) => (r.id, self.web_read(caller, r.params)),
            R::WebAct(r) => (r.id, self.web_act(caller, r.params)),
            R::DialogOpen(r) => (r.id, self.dialog_open(caller, r.params)),
            R::DialogSave(r) => (r.id, self.dialog_save(caller, r.params)),
            R::VoiceHear(r) => (r.id, self.voice_hear(caller, r.params)),
            R::VoiceMode(r) => (r.id, self.voice_mode(caller, r.params)),
            R::SystemState(r) => (r.id, self.system_state(caller, r.params)),
            R::SystemSet(r) => (r.id, self.system_set(caller, r.params)),
            R::SystemAct(r) => (r.id, self.system_act(caller, r.params)),
            R::SystemAccess(r) => (r.id, self.system_access(caller, r.params)),
            R::SystemAccessOpen(r) => (r.id, self.system_access_open(caller, r.params)),
            R::RoutinesList(r) => (r.id, self.routines_list(caller, r.params)),
            R::RoutinesSet(r) => (r.id, self.routines_set(caller, r.params)),
            R::RoutinesRemove(r) => (r.id, self.routines_remove(caller, r.params)),
            R::RoutinesRun(r) => (r.id, self.routines_run(caller, r.params)),
            R::RoutinesStop(r) => (r.id, self.routines_stop(caller, r.params)),
            R::RoutinesRuns(r) => (r.id, self.routines_runs(caller, r.params)),
            R::RoutinesAnswer(r) => (r.id, self.routines_answer(caller, r.params)),
            R::RoutinesPresence(r) => (r.id, self.routines_presence(caller, r.params)),
            R::ClipboardRead(r) => (r.id, self.clipboard_read(caller, r.params)),
            R::ClipboardWrite(r) => (r.id, self.clipboard_write(caller, r.params)),
            R::ClipboardRestore(r) => (r.id, self.clipboard_restore(caller, r.params)),
            R::McpList(r) => (r.id, self.mcp_list(caller, r.params)),
            R::McpSave(r) => (r.id, self.mcp_save(caller, r.params)),
            R::McpSetEnabled(r) => (r.id, self.mcp_set_enabled(caller, r.params)),
            R::McpRemove(r) => (r.id, self.mcp_remove(caller, r.params)),
            R::McpPreviewImport(r) => (r.id, self.mcp_preview_import(caller, r.params)),
            R::McpTools(r) => (r.id, self.mcp_tools(caller, r.params)),
            R::McpSetTool(r) => (r.id, self.mcp_set_tool(caller, r.params)),
            R::McpSetSecret(r) => (r.id, self.mcp_set_secret(caller, r.params)),
            R::McpResources(r) => (r.id, self.mcp_resources(caller, r.params)),
            R::McpReadResource(r) => (r.id, self.mcp_read_resource(caller, r.params)),
            R::McpPrompts(r) => (r.id, self.mcp_prompts(caller, r.params)),
            R::McpGetPrompt(r) => (r.id, self.mcp_get_prompt(caller, r.params)),
            R::PhoneStatus(r) => (r.id, self.phone_status(caller, r.params)),
            R::PhoneSetEnabled(r) => (r.id, self.phone_set_enabled(caller, r.params)),
            R::PhonePair(r) => (r.id, self.phone_pair(caller, r.params)),
            R::PhoneUnpair(r) => (r.id, self.phone_unpair(caller, r.params)),
            R::PhoneAsks(r) => (r.id, self.phone_asks(caller, r.params)),
            R::PhoneTell(r) => (r.id, self.phone_tell(caller, r.params)),
            R::PhoneLineTaken(r) => (r.id, self.phone_line_taken(caller, r.params)),
            R::MessengerStatus(r) => (r.id, self.messenger_status(caller, r.params)),
            R::MessengerConnect(r) => (r.id, self.messenger_connect(caller, r.params)),
            R::MessengerPair(r) => (r.id, self.messenger_pair(caller, r.params)),
            R::MessengerDisconnect(r) => (r.id, self.messenger_disconnect(caller, r.params)),
            R::MessengerSend(r) => (r.id, self.messenger_send(caller, r.params)),
            R::MessengerEdit(r) => (r.id, self.messenger_edit(caller, r.params)),
            R::MessengerTyping(r) => (r.id, self.messenger_typing(caller, r.params)),
            R::FriendsStatus(r) => (r.id, self.friends_status(caller, r.params)),
            R::FriendsTurnOn(r) => (r.id, self.friends_turn_on(caller, r.params)),
            R::FriendsTurnOff(r) => (r.id, self.friends_turn_off(caller, r.params)),
            R::FriendsAdd(r) => (r.id, self.friends_add(caller, r.params)),
            R::FriendsAnswer(r) => (r.id, self.friends_answer(caller, r.params)),
            R::FriendsUpdate(r) => (r.id, self.friends_update(caller, r.params)),
            R::FriendsRemove(r) => (r.id, self.friends_remove(caller, r.params)),
            R::FriendsSend(r) => (r.id, self.friends_send(caller, r.params)),
            R::FriendsReply(r) => (r.id, self.friends_reply(caller, r.params)),
            R::CallCheck(r) => (r.id, self.call_check(caller, r.params)),
            R::CallStart(r) => (r.id, self.call_start(caller, r.params)),
            R::CallSay(r) => (r.id, self.call_say(caller, r.params)),
            R::CallHush(r) => (r.id, self.call_hush(caller, r.params)),
            R::CallEnd(r) => (r.id, self.call_end(caller, r.params)),
            R::HandsStart(r) => (r.id, self.hands_start(caller, r.params)),
            R::HandsStop(r) => (r.id, self.hands_stop(caller, r.params)),
            R::HandsPointer(r) => (r.id, self.hands_pointer(caller, r.params)),
            R::AttentionGet(r) => (r.id, self.attention_get(caller, r.params)),
            R::AttentionNote(r) => (r.id, self.attention_note(caller, r.params)),
            R::AttentionNotes(r) => (r.id, self.attention_notes(caller, r.params)),
            R::AttentionForget(r) => (r.id, self.attention_forget(caller, r.params)),
            R::SeenStatus(r) => (r.id, self.seen_status(caller, r.params)),
            R::SeenSearch(r) => (r.id, self.seen_search(caller, r.params)),
            R::SeenForget(r) => (r.id, self.seen_forget(caller, r.params)),
            R::SeenShow(r) => (r.id, self.seen_show(caller, r.params)),
        }
    }
}
