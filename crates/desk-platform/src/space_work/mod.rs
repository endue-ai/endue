//! The signed-in account's work, results, attention and insights on the public space gateway.
mod account;
mod details;
mod metrics;
mod records;
pub use metrics::*;
mod writes;
pub use records::*;
pub use writes::{Narrowing, NewRun, Resolution};

use crate::{
    ErrorKind, Platform, PlatformError, Result,
    http::{encode, with_query},
    spaces::space_path,
};
use desk_sys::net::Method;
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::Value;

#[derive(Deserialize)]
struct Meta {
    pagination: Page,
}
#[derive(Deserialize)]
struct Envelope<T> {
    data: Vec<T>,
    meta: Meta,
}

fn scoped(ok: bool) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(PlatformError::new(
            ErrorKind::NotFound,
            "This resource is unavailable in the selected space.",
        ))
    }
}
fn resource(collection: &str, id: &str) -> String {
    format!("/api/v1/{collection}/{}", encode(id))
}

impl Platform {
    fn work_get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        self.read(Method::Get, path, None, "space work")
    }
    fn work_post<T: DeserializeOwned>(&self, path: &str, body: Value) -> Result<T> {
        self.read(Method::Post, path, Some(&body), "space work change")
    }
    pub fn work_access(&self, space: &str) -> Result<Access> {
        let viewer = self.space(space)?.viewer;
        let has = |key: &str, legacy: bool| {
            viewer.as_ref().is_some_and(|v| match &v.permission_keys {
                Some(keys) => keys.iter().any(|k| k == key),
                None => v
                    .capabilities
                    .iter()
                    .any(|k| k == "space.manage" || (legacy && k == "room.work")),
            })
        };
        Ok(Access {
            create: has("work.create", true),
            run: has("work.run.any", true) || has("work.run.own", true),
            update: has("work.update.any", true) || has("work.update.own", true),
            cancel: has("work.cancel.any", true) || has("work.cancel.own", true),
            submit: has("result.submit", true),
            accept: has("result.accept", false),
            audit: has("audit.read", false),
            cost: has("budget.read", false),
        })
    }
    pub fn work_items(
        &self,
        space: &str,
        page: u64,
        limit: u64,
        status: &str,
        rooms: &str,
    ) -> Result<Items> {
        let path = with_query(
            &format!("{}/work-items", space_path(space)),
            &[
                ("page", Some(page.to_string())),
                ("limit", Some(limit.to_string())),
                ("status", Some(status.into())),
                ("rooms", Some(rooms.into())),
            ],
        );
        let res: Envelope<Item> = self.read_whole(Method::Get, &path, "work item page")?;
        scoped(res.data.iter().all(|r| r.space_id == space))?;
        Ok(Items {
            items: res.data,
            pagination: res.meta.pagination,
        })
    }
    pub fn work_results(
        &self,
        space: &str,
        page: u64,
        limit: u64,
        room: Option<&str>,
    ) -> Result<Results> {
        let path = with_query(
            &format!("{}/results", space_path(space)),
            &[
                ("page", Some(page.to_string())),
                ("limit", Some(limit.to_string())),
                ("room_id", room.map(String::from)),
            ],
        );
        let res: Envelope<ResultRow> = self.read_whole(Method::Get, &path, "work result page")?;
        scoped(res.data.iter().all(|r| {
            r.space_id == space && room.is_none_or(|id| r.room_id.as_deref() == Some(id))
        }))?;
        Ok(Results {
            items: res.data,
            pagination: res.meta.pagination,
        })
    }
    pub fn work_attention(&self, space: &str, state: &str) -> Result<AttentionList> {
        let path = with_query(
            &format!("{}/attention-items", space_path(space)),
            &[("state", Some(state.into()))],
        );
        let items: Vec<AttentionRow> = self.work_get(&path)?;
        scoped(items.iter().all(|r| r.space_id == space))?;
        Ok(AttentionList { items })
    }
    pub fn work_analytics(&self, space: &str, days: u64) -> Result<Analytics> {
        let path = with_query(
            &format!("{}/analytics", space_path(space)),
            &[("days", Some(days.to_string()))],
        );
        let session = self.work_session()?;
        let access = session.work_access(space)?;
        let mut metrics: Analytics = session.work_get(&path)?;
        if !access.cost {
            metrics.totals.credits_spent = None;
            metrics.previous.credits_spent = None;
        }
        Ok(metrics)
    }
    pub fn work_audit(&self, space: &str, limit: u64, cursor: Option<&str>) -> Result<Audit> {
        let path = with_query(
            &format!("{}/audit", space_path(space)),
            &[
                ("limit", Some(limit.to_string())),
                ("cursor", cursor.map(String::from)),
            ],
        );
        self.work_get(&path)
    }
}
