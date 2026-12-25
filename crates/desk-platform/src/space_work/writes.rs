use super::{details::ItemWire, *};
use serde::Serialize;
use serde_json::json;
#[derive(Serialize)]
pub struct Narrowing {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excluded_criteria: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excluded_deliverables: Option<Vec<String>>,
}
#[derive(Serialize)]
pub struct NewRun {
    pub client_request_id: String,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instruction: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub narrowed: Option<Narrowing>,
}
#[derive(Serialize)]
pub struct Resolution {
    pub option_key: String,
    pub expected_revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excluded_criteria: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excluded_deliverables: Option<Vec<String>>,
}

impl Platform {
    pub fn create_work_item(
        &self,
        space: &str,
        key: &str,
        title: Option<&str>,
        goal: &str,
        kind: &str,
    ) -> Result<ItemDetail> {
        let session = self.work_session()?;
        let mut body = json!({"client_request_id":key,"request":{"goal":goal,"deliverables":[{"key":"output","kind":kind}],"assumptions":[],"acceptance_criteria":[],"input_refs":[]}});
        if let Some(title) = title {
            body["title"] = title.into();
        }
        let row: ItemWire =
            session.work_post(&format!("{}/work-items", space_path(space)), body)?;
        row.in_space(space)
    }
    pub fn start_work_run(&self, space: &str, id: &str, draft: &NewRun) -> Result<ItemDetail> {
        let session = self.work_session()?;
        session.work_item(space, id)?;
        let row: ItemWire = session.work_post(
            &format!("{}/runs", resource("work-items", id)),
            json!(draft),
        )?;
        let detail = row.in_space(space)?;
        scoped(detail.item.id == id)?;
        Ok(detail)
    }
    pub fn command_work_run(
        &self,
        space: &str,
        id: &str,
        command: &str,
        revision: u64,
    ) -> Result<RunBrief> {
        let session = self.work_session()?;
        session.work_run(space, id)?;
        let row: RunBrief = session.work_post(
            &format!("{}/commands", resource("work-runs", id)),
            json!({"command":command,"expected_revision":revision}),
        )?;
        scoped(row.id == id)?;
        Ok(row)
    }
    pub fn resolve_work_attention(
        &self,
        space: &str,
        id: &str,
        draft: &Resolution,
    ) -> Result<AttentionRow> {
        let session = self.work_session()?;
        // There is no global attention read. Establish current visibility through the space collection.
        scoped(
            session
                .work_attention(space, "open")?
                .items
                .iter()
                .any(|r| r.id == id),
        )?;
        let row: AttentionRow = session.work_post(
            &format!("{}/resolve", resource("attention-items", id)),
            json!(draft),
        )?;
        scoped(row.id == id && row.space_id == space)?;
        Ok(row)
    }
    pub fn add_work_version(
        &self,
        space: &str,
        id: &str,
        key: &str,
        base: &str,
        artifact: &str,
    ) -> Result<Version> {
        let session = self.work_session()?;
        session.work_result(space, id)?;
        let row:Version=session.work_post(&format!("{}/versions",resource("work-results",id)),json!({"client_request_id":key,"base_version_id":base,"source":{"type":"artifact","id":artifact}}))?;
        scoped(row.result_id == id)?;
        Ok(row)
    }
    pub fn accept_work_version(
        &self,
        space: &str,
        id: &str,
        version: Option<&str>,
        revision: u64,
    ) -> Result<ResultRow> {
        let session = self.work_session()?;
        session.work_result(space, id)?;
        let row: ResultRow = session.work_post(
            &format!("{}/accept", resource("work-results", id)),
            json!({"version_id":version,"expected_revision":revision}),
        )?;
        scoped(row.id == id && row.space_id == space)?;
        Ok(row)
    }
}
