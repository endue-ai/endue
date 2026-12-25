//! computer.apps.usage (ADR 0931): what each running app uses of the computer now, so an agent can say
//! what slows it down before anyone quits anything. An app's numbers are its process and those under
//! it by parent, each counted for the nearest app above it; a process the system starts for an app
//! (a page of Safari's) is no app's here. Command lines are never read.

use std::collections::{BTreeMap, BTreeSet};

use desk_bridge::{ComputerAppUsage, ComputerAppsUsageParams, ComputerAppsUsageResult, ErrorCode};
use desk_computer::apps::App;

use super::read::holds;
use crate::core_processes::{Row, process_numbers};
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// How many apps a call that names no limit gets.
const APPS: usize = 10;

/// What the processes of one app come to.
#[derive(Default)]
struct Sum {
    cpu: f64,
    kib: u64,
    processes: u64,
}

impl Core {
    pub(crate) fn computer_usage(&self, caller: &str, params: ComputerAppsUsageParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let apps = computer.apps().map_err(sys_error)?;
        let rows = process_numbers().map_err(|why| {
            let why = format!("the desk could not read the system's process list: {why}");
            error(ErrorCode::Unsupported, why)
        })?;
        let limit = params.limit.and_then(|n| usize::try_from(n).ok());
        // Every app is summed before the scope narrows them: another app's processes are never
        // counted for the one above it.
        let mut used = usage(&apps, &rows);
        used.retain(|app| holds(&params.scope, app.bundle_id.as_deref()));
        used.truncate(limit.unwrap_or(APPS));
        let cores = std::thread::available_parallelism().ok();
        json(ComputerAppsUsageResult {
            apps: used,
            cores: cores.and_then(|n| u64::try_from(n.get()).ok()),
        })
    }
}

/// The regular apps of `apps` with what `rows` say they use, the busiest first. An app the list no
/// longer has a process of ended meanwhile and is left out.
fn usage(apps: &[App], rows: &[Row]) -> Vec<ComputerAppUsage> {
    let regular: BTreeMap<u64, &App> = apps
        .iter()
        .filter(|app| app.regular)
        .filter_map(|app| Some((u64::try_from(app.pid).ok()?, app)))
        .collect();
    let parents: BTreeMap<u64, u64> = rows.iter().map(|row| (row.pid, row.parent)).collect();
    let mut sums: BTreeMap<u64, Sum> = BTreeMap::new();
    for row in rows {
        let Some(app) = above(row.pid, &parents, |pid| regular.contains_key(&pid)) else {
            continue;
        };
        let sum = sums.entry(app).or_default();
        sum.cpu += row.cpu.max(0.0);
        sum.kib = sum.kib.saturating_add(row.rss_kib);
        sum.processes += 1;
    }
    let mut out: Vec<ComputerAppUsage> = sums
        .into_iter()
        .filter_map(|(pid, sum)| {
            let app = regular.get(&pid)?;
            Some(ComputerAppUsage {
                pid: i64::from(app.pid),
                name: named(app),
                bundle_id: app.bundle_id.clone().filter(|id| !id.is_empty()),
                // A tenth of a percent is all the list itself says.
                cpu: (sum.cpu * 10.0).round() / 10.0,
                memory: sum.kib.saturating_mul(1024),
                processes: sum.processes,
            })
        })
        .collect();
    out.sort_by(|a, b| b.cpu.total_cmp(&a.cpu).then(b.memory.cmp(&a.memory)));
    out
}

/// The nearest process from `pid` up, itself first, that `is_app`.
fn above(pid: u64, parents: &BTreeMap<u64, u64>, is_app: impl Fn(u64) -> bool) -> Option<u64> {
    let mut seen = BTreeSet::new();
    let mut at = pid;
    // A list read while processes come and go may name a parent in a circle.
    while seen.insert(at) {
        if is_app(at) {
            return Some(at);
        }
        at = *parents.get(&at)?;
    }
    None
}

/// The app's name, or its bundle id where it has none.
fn named(app: &App) -> String {
    let name = Some(app.name.trim()).filter(|name| !name.is_empty());
    let id = app.bundle_id.as_deref().filter(|id| !id.is_empty());
    name.or(id).unwrap_or("?").to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(pid: i32, name: &str, regular: bool) -> App {
        App {
            pid,
            name: name.to_owned(),
            bundle_id: Some(format!("com.example.{pid}")),
            path: None,
            active: false,
            hidden: false,
            regular,
        }
    }

    fn rows(rows: &[(u64, u64, u64, f64)]) -> Vec<Row> {
        rows.iter()
            .map(|&(pid, parent, rss_kib, cpu)| Row::numbers(pid, parent, rss_kib, cpu))
            .collect()
    }

    fn told(apps: &[App], list: &[Row]) -> Vec<(i64, f64, u64, u64)> {
        let used = usage(apps, list);
        used.iter()
            .map(|a| (a.pid, a.cpu, a.memory / 1024, a.processes))
            .collect()
    }

    #[test]
    fn an_app_is_summed_with_the_processes_under_it_and_the_busiest_comes_first() {
        let apps = [
            app(10, "Mail", true),
            app(20, "Editor", true),
            app(30, "Notes", true),
        ];
        let list = rows(&[
            (1, 0, 900, 90.0),
            (10, 1, 100, 1.0),
            (20, 1, 200, 2.5),
            (21, 20, 300, 40.1),
            (22, 21, 400, 60.2),
            (30, 1, 500, 1.0),
        ]);
        assert_eq!(
            told(&apps, &list),
            [(20, 102.8, 900, 3), (30, 1.0, 500, 1), (10, 1.0, 100, 1)],
            "CPU first, then memory; launchd is no app's"
        );
    }

    #[test]
    fn a_process_counts_for_the_nearest_app_above_it() {
        let apps = [app(10, "Terminal", true), app(12, "Player", true)];
        let list = rows(&[
            (10, 1, 1, 1.0),
            (11, 10, 1, 1.0),
            (12, 11, 1, 1.0),
            (13, 12, 1, 5.0),
        ]);
        assert_eq!(told(&apps, &list), [(12, 6.0, 2, 2), (10, 2.0, 2, 2)]);
    }

    #[test]
    fn helpers_apps_that_ended_and_circles_are_left_out() {
        let apps = [
            app(10, "Menu bar thing", false),
            app(20, "Gone", true),
            app(-1, "No process", true),
        ];
        let list = rows(&[
            (10, 1, 1, 9.0),
            (40, 41, 1, 1.0),
            (41, 40, 1, 1.0),
            (5, 5, 1, 1.0),
        ]);
        assert!(told(&apps, &list).is_empty());
        assert!(told(&apps, &[]).is_empty());
    }

    #[test]
    fn an_app_with_no_name_goes_by_its_id_and_a_negative_number_counts_as_none() {
        let mut nameless = app(10, "  ", true);
        let list = rows(&[(10, 1, u64::MAX, -3.0)]);
        let used = usage(std::slice::from_ref(&nameless), &list);
        assert_eq!(used[0].name, "com.example.10");
        assert_eq!((used[0].cpu, used[0].memory), (0.0, u64::MAX));
        nameless.bundle_id = Some(String::new());
        let used = usage(&[nameless], &list);
        assert_eq!(
            (used[0].name.as_str(), used[0].bundle_id.as_deref()),
            ("?", None)
        );
    }
}
