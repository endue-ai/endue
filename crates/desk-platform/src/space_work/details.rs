use super::*;
#[derive(Deserialize)]
pub(super) struct ItemWire {
    #[serde(flatten)]
    item: Item,
    pending_run: Option<serde::de::IgnoredAny>,
    request: RequestFields,
    results: Vec<ResultRow>,
    attention_items: Vec<AttentionRow>,
}
impl ItemWire {
    pub(super) fn in_space(self, space: &str) -> Result<ItemDetail> {
        scoped(
            self.item.space_id == space
                && self
                    .results
                    .iter()
                    .all(|r| r.space_id == space && r.work_item_id == self.item.id)
                && self.attention_items.iter().all(|r| r.space_id == space),
        )?;
        Ok(ItemDetail {
            item: self.item,
            pending_change: self.pending_run.is_some(),
            request: self.request,
            results: self.results,
            attention_items: self.attention_items,
        })
    }
}
#[derive(Deserialize)]
struct ResultWire {
    #[serde(flatten)]
    result: ResultRow,
    versions: Vec<Version>,
}

impl Platform {
    pub fn work_item(&self, space: &str, id: &str) -> Result<ItemDetail> {
        let row: ItemWire = self.work_get(&resource("work-items", id))?;
        scoped(row.item.id == id)?;
        row.in_space(space)
    }
    pub fn work_result(&self, space: &str, id: &str) -> Result<ResultDetail> {
        let row: ResultWire = self.work_get(&resource("work-results", id))?;
        scoped(
            row.result.space_id == space
                && row.result.id == id
                && row.versions.iter().all(|v| v.result_id == id),
        )?;
        Ok(ResultDetail {
            result: row.result,
            versions: row.versions,
        })
    }
    pub fn work_run(&self, space: &str, id: &str) -> Result<Run> {
        let run: Run = self.work_get(&resource("work-runs", id))?;
        scoped(run.id == id && run.space_id == space)?;
        Ok(run)
    }
    pub fn work_run_cost(&self, space: &str, id: &str) -> Result<Cost> {
        let session = self.work_session()?;
        session.work_run(space, id)?;
        let mut cost: Cost = session.work_get(&format!("{}/cost", resource("work-runs", id)))?;
        scoped(cost.run_id == id)?;
        if cost.state != "available" {
            cost.settled_credits = None;
        }
        Ok(cost)
    }
    pub fn work_history(&self, space: &str, id: &str) -> Result<History> {
        let path = with_query(
            &format!("{}/run-history", space_path(space)),
            &[("work_item_id", Some(id.into()))],
        );
        let mut history: History = self.work_get(&path)?;
        scoped(history.runs.iter().all(|r| r.work_item_id == id))?;
        for run in &mut history.runs {
            if !history.cost_visible {
                run.cost.state = "hidden".into();
            }
            if run.cost.state != "available" {
                run.cost.settled_credits = None;
            }
        }
        Ok(history)
    }
}
