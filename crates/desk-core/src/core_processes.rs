//! app.processes (ADR 0464): the desk's own processes, read from the system's process list. The
//! desk's process comes first, then every process under it, each once, with its kind, its name, its
//! resident memory and its CPU. A program an app started (proc.spawn) and its children are
//! `program`, with the app that started it. Command lines never leave this module: they only tell a
//! page from the GPU process and name a utility's service.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use desk_bridge::{
    AppProcessesParams, AppProcessesResult, DeskProcess, DeskProcessKind, ErrorCode, Permission,
};

use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// The longest name a process keeps.
const NAME_MAX: usize = 200;

/// One row of the system's process list: its program's path, and its command line, which only
/// tells the kinds apart.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Row {
    pub(crate) pid: u64,
    pub(crate) parent: u64,
    pub(crate) rss_kib: u64,
    pub(crate) cpu: f64,
    program: String,
    args: String,
}

#[cfg(test)]
impl Row {
    pub(crate) fn numbers(pid: u64, parent: u64, rss_kib: u64, cpu: f64) -> Self {
        let (program, args) = (String::new(), String::new());
        Self {
            pid,
            parent,
            rss_kib,
            cpu,
            program,
            args,
        }
    }
}

impl Core {
    pub(crate) fn app_processes(&self, caller: &str, params: AppProcessesParams) -> Answer {
        self.check(caller, &Permission::PermManage(params.scope), &Target::None)?;
        let rows = process_list().map_err(|why| {
            let why = format!("The desk could not read the system's process list: {why}");
            error(ErrorCode::Unsupported, why)
        })?;
        let processes = desk_processes(u64::from(std::process::id()), &rows, &self.programs());
        json(AppProcessesResult { processes })
    }

    /// The programs callers started that run now, by pid: who started each.
    fn programs(&self) -> BTreeMap<u64, String> {
        let processes = self
            .processes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        processes
            .entries
            .values()
            .filter_map(|entry| {
                let pid = entry.process.as_ref()?.pid()?;
                Some((u64::from(pid), entry.caller.clone()))
            })
            .collect()
    }
}

/// The system's process list, read twice: pid, parent, resident KiB, CPU and the program's path,
/// then each pid's command line. A path may hold spaces, so each is the last column of its list.
#[cfg(unix)]
fn process_list() -> Result<Vec<Row>, String> {
    let lines = ps("pid=,args=")?;
    Ok(rows(&ps(STATS)?, &lines))
}

/// Every process's numbers, with no command line read (computer.apps.usage, ADR 0931).
#[cfg(unix)]
pub(crate) fn process_numbers() -> Result<Vec<Row>, String> {
    Ok(rows(&ps(STATS)?, ""))
}

#[cfg(not(unix))]
pub(crate) fn process_numbers() -> Result<Vec<Row>, String> {
    process_list()
}

/// The columns of the numbers, the program's path last.
#[cfg(unix)]
const STATS: &str = "pid=,ppid=,rss=,pcpu=,comm=";

#[cfg(unix)]
fn ps(columns: &str) -> Result<String, String> {
    let ps = if cfg!(target_os = "macos") {
        "/bin/ps"
    } else {
        "ps"
    };
    let out = std::process::Command::new(ps)
        .args(["-axo", columns])
        .env("LC_ALL", "C")
        .output()
        .map_err(|why| why.to_string())?;
    if !out.status.success() {
        return Err(format!("ps exited with {}", out.status));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(not(unix))]
fn process_list() -> Result<Vec<Row>, String> {
    Err("this system has no process list the desk reads yet".to_owned())
}

/// The rows of the two lists, joined by pid. `ps` gives them, which only Unix has.
#[cfg(any(unix, test))]
fn rows(stats: &str, lines: &str) -> Vec<Row> {
    let args: BTreeMap<u64, &str> = lines
        .lines()
        .filter_map(|line| {
            let mut rest = line;
            let pid = field(&mut rest)?.parse().ok()?;
            Some((pid, rest.trim()))
        })
        .collect();
    stats
        .lines()
        .filter_map(|line| {
            let mut rest = line;
            let pid = field(&mut rest)?.parse().ok()?;
            Some(Row {
                pid,
                parent: field(&mut rest)?.parse().ok()?,
                rss_kib: field(&mut rest)?.parse().ok()?,
                cpu: field(&mut rest)?.parse().ok()?,
                program: rest.trim().to_owned(),
                args: args.get(&pid).copied().unwrap_or_default().to_owned(),
            })
        })
        .collect()
}

/// The next whitespace-separated field of `rest`, which moves past it.
#[cfg(any(unix, test))]
fn field<'a>(rest: &mut &'a str) -> Option<&'a str> {
    let text = rest.trim_start();
    let end = text.find(char::is_whitespace).unwrap_or(text.len());
    let (field, after) = text.split_at(end);
    *rest = after;
    (!field.is_empty()).then_some(field)
}

/// `root` and every process under it, breadth first, each once.
fn desk_processes(root: u64, rows: &[Row], programs: &BTreeMap<u64, String>) -> Vec<DeskProcess> {
    let by_pid: BTreeMap<u64, &Row> = rows.iter().map(|row| (row.pid, row)).collect();
    let mut children: BTreeMap<u64, BTreeSet<u64>> = BTreeMap::new();
    for row in rows.iter().filter(|row| row.pid != row.parent) {
        children.entry(row.parent).or_default().insert(row.pid);
    }
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    let mut queue = VecDeque::from([(root, None::<String>)]);
    while let Some((pid, started_by)) = queue.pop_front() {
        let Some(row) = by_pid.get(&pid).filter(|_| seen.insert(pid)) else {
            continue;
        };
        let started_by = programs.get(&pid).cloned().or(started_by);
        let kind = match (&started_by, pid == root) {
            (_, true) => DeskProcessKind::Desk,
            (Some(_), false) => DeskProcessKind::Program,
            (None, false) => kind_of(&row.args),
        };
        let name = match (kind, flag(&row.args, "--utility-sub-type=")) {
            (DeskProcessKind::Utility, Some(service)) => clipped(service),
            _ => program_name(&row.program),
        };
        for child in children.get(&pid).into_iter().flatten() {
            queue.push_back((*child, started_by.clone()));
        }
        out.push(DeskProcess {
            pid,
            parent_pid: row.parent,
            kind,
            name,
            started_by,
            rss_bytes: row.rss_kib.saturating_mul(1024),
            cpu_percent: row.cpu.max(0.0),
        });
    }
    out
}

/// What a process under the desk is, from its command line: the browser engine's own processes say
/// their `--type`; any other is a helper the desk started.
fn kind_of(args: &str) -> DeskProcessKind {
    match flag(args, "--type=").as_deref() {
        Some("gpu-process") => DeskProcessKind::Gpu,
        Some("renderer") => DeskProcessKind::Page,
        Some(_) => DeskProcessKind::Utility,
        None => DeskProcessKind::Helper,
    }
}

/// The value of the option `name` (`--type=`) on a command line, when it has one.
fn flag(args: &str, name: &str) -> Option<String> {
    args.split_whitespace()
        .find_map(|word| word.strip_prefix(name))
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

/// The program's file name: its path after the last `/`, without a login shell's leading `-`.
fn program_name(program: &str) -> String {
    let name = program.rsplit('/').next().unwrap_or_default();
    let name = name.trim().trim_start_matches('-');
    clipped(if name.is_empty() { "unknown" } else { name }.to_owned())
}

fn clipped(name: String) -> String {
    name.chars().take(NAME_MAX).collect()
}

#[cfg(test)]
mod tests;
