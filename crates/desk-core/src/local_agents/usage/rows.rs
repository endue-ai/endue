//! agents.usage's rows: a span cut at quarter hours, and each account's counts in it grouped by
//! day or hour (at the span's UTC offset), session, model or project.

use std::collections::BTreeMap;

use desk_bridge::{LocalAgentId, UsageGroupBy, UsageRow};

use super::records::{Bucket, QUARTER, State, slot};

/// A span: `from` inclusive, `to` exclusive, in seconds, and the UTC offset `from` is written at.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Span {
    pub(crate) from: i64,
    pub(crate) to: i64,
    pub(crate) offset: i64,
}

/// The span of `from` and `to`, or why it is not one.
pub(crate) fn span(from: &str, to: &str) -> Result<Span, String> {
    let read = |name: &str, text: &str| {
        crate::time::parse_rfc3339(text).ok_or_else(|| format!("{name} is not an RFC 3339 time"))
    };
    let (start, end) = (read("from", from)?, read("to", to)?);
    if start % QUARTER != 0 || end % QUARTER != 0 {
        return Err("from and to fall on a quarter hour".to_owned());
    }
    if end <= start {
        return Err("to comes after from".to_owned());
    }
    Ok(Span {
        from: start,
        to: end,
        offset: offset_of(from).unwrap_or(0),
    })
}

/// The UTC offset an RFC 3339 time is written at, in seconds.
fn offset_of(text: &str) -> Option<i64> {
    let at = text.len().checked_sub(6)?;
    let tail = text.get(at..)?;
    let sign = match tail.as_bytes().first()? {
        b'+' => 1,
        b'-' => -1,
        _ => return Some(0),
    };
    let hours: i64 = tail.get(1..3)?.parse().ok()?;
    let minutes: i64 = tail.get(4..6)?.parse().ok()?;
    Some(sign * (hours * 3600 + minutes * 60))
}

/// What agents.usage asks for, with each program's account id.
pub(crate) struct Ask {
    pub(crate) span: Span,
    pub(crate) group: UsageGroupBy,
    pub(crate) agents: Vec<(LocalAgentId, String)>,
}

#[derive(Default)]
struct Sum {
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write: u64,
    reasoning: Option<u64>,
    turns: u64,
    side: u64,
    first: Option<i64>,
    last: Option<i64>,
}

impl Sum {
    fn add(&mut self, b: &Bucket) {
        self.input += b.input;
        self.output += b.output;
        self.cache_read += b.cache_read;
        self.cache_write += b.cache_write;
        if let Some(r) = b.reasoning {
            self.reasoning = Some(self.reasoning.unwrap_or(0) + r);
        }
        self.turns += b.turns;
        self.side += b.side;
        self.first = Some(self.first.map_or(b.first, |f| f.min(b.first)));
        self.last = Some(self.last.map_or(b.last, |l| l.max(b.last)));
    }
}

fn day(secs: i64, offset: i64) -> String {
    let local = u64::try_from(secs + offset).unwrap_or(0);
    crate::time::rfc3339(local)[..10].to_owned()
}

fn hour(secs: i64, offset: i64) -> String {
    let local = secs + offset;
    let start = local - local.rem_euclid(3600) - offset;
    crate::time::rfc3339(u64::try_from(start).unwrap_or(0))
}

/// Every row of `ask`'s span, by agent and account, then by its key.
pub(super) fn rows(state: &State, ask: &Ask) -> Vec<UsageRow> {
    let span = ask.span;
    let mut groups: BTreeMap<(usize, String), Sum> = BTreeMap::new();
    for file in state.files.values() {
        if !ask.agents.iter().any(|(a, _)| *a == file.agent) {
            continue;
        }
        for b in &file.buckets {
            if b.quarter < span.from || b.quarter >= span.to {
                continue;
            }
            let key = match ask.group {
                UsageGroupBy::Day => day(b.quarter, span.offset),
                UsageGroupBy::Hour => hour(b.quarter, span.offset),
                UsageGroupBy::Session => file.session.clone(),
                UsageGroupBy::Model => b.model.clone(),
                UsageGroupBy::Project => b.project.clone(),
            };
            groups.entry((slot(file.agent), key)).or_default().add(b);
        }
    }
    let mut rows = Vec::new();
    for ((agent_slot, key), sum) in groups {
        let Some((agent, account)) = ask.agents.iter().find(|(a, _)| slot(*a) == agent_slot) else {
            continue;
        };
        let at =
            |secs: Option<i64>| crate::time::rfc3339(u64::try_from(secs.unwrap_or(0)).unwrap_or(0));
        let mut row = UsageRow {
            agent: *agent,
            account: account.clone(),
            day: None,
            hour: None,
            session: None,
            model: None,
            project: None,
            title: None,
            branch: None,
            input: sum.input,
            output: sum.output,
            cache_read: sum.cache_read,
            cache_write: sum.cache_write,
            reasoning: sum.reasoning,
            turns: sum.turns,
            side: sum.side,
            first_at: at(sum.first),
            last_at: at(sum.last),
        };
        match ask.group {
            UsageGroupBy::Day => row.day = Some(key),
            UsageGroupBy::Hour => row.hour = Some(key),
            UsageGroupBy::Session => row.session = Some(key),
            UsageGroupBy::Model => row.model = Some(key),
            UsageGroupBy::Project => row.project = Some(key),
        }
        rows.push(row);
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_span_falls_on_quarter_hours_and_keeps_its_offset() {
        let s = span("2026-11-03T00:00:00+09:00", "2026-11-03T00:15:00+09:00").unwrap();
        assert_eq!(s.offset, 9 * 3600);
        assert_eq!(s.to - s.from, 900);
        assert!(span("2026-11-03T00:10:00Z", "2026-11-04T00:00:00Z").is_err());
        assert!(span("2026-11-04T00:00:00Z", "2026-11-03T00:00:00Z").is_err());
        assert!(span("now", "2026-11-03T00:00:00Z").is_err());
        let at = crate::time::parse_rfc3339("2026-11-03T15:30:00Z").unwrap();
        assert_eq!(day(at, 9 * 3600), "2026-11-04");
        assert_eq!(hour(at, 5 * 3600 + 1800), "2026-11-03T15:30:00Z");
        assert_eq!(hour(at, 0), "2026-11-03T15:00:00Z");
    }
}
