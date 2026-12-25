//! app.submit (ADR 0967): an app app.save wrote, sent to a market for its review as app.export packs
//! it (ADR 0961). It packs the app again with the same checks, and sends it only when the bundle is
//! the one whose sha256 the person looked at, with its list of what looks private, and the files
//! are still the ones the trial opened. For now the market is on this computer: desk-sys's
//! `fetch_loopback` reaches only loopback addresses, through no proxy, and follows no redirect.
//! The submission carries the bundle, its sha256, the digest tried, the trial's report and picture
//! and the desk's version (specs/market/v0 MarketSubmission). The market's answer
//! (MarketSubmissionResult) comes back as it is, a refusal with its reasons included; an answer
//! that is not one, a redirect or another status is the market's failure.

use std::collections::BTreeMap;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_bridge::{
    AppSubmitParams, AppSubmitResult, BridgeError, ErrorCode, MarketSubmission,
    MarketSubmissionFormat, MarketSubmissionResult, MarketSubmissionState, MarketSubmissionTrial,
    Permission,
};
use desk_sys::net::{Method, Request, fetch_loopback, loopback::on_this_computer};

use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// The most bytes of a market's answer that are read.
const ANSWER_MAX: u64 = 64 << 10;
/// How long a market may take to answer.
const WAIT: Duration = Duration::from_secs(60);
/// The most reasons, and characters of each, kept from a refusal (MarketSubmissionResult).
const REASONS: usize = 20;
const REASON_CHARS: usize = 500;

fn failed(why: String) -> BridgeError {
    error(ErrorCode::IoError, why)
}

impl Core {
    pub(crate) fn app_submit(&self, caller: &str, params: AppSubmitParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        if !market_address(&params.market) {
            return Err(error(
                ErrorCode::InvalidParams,
                format!(
                    "{} is not a market's address: an http or https URL ending in /",
                    params.market
                ),
            ));
        }
        let posted = format!("{}submissions", params.market);
        // Where it goes is said before the app is read: no market elsewhere is ever sent anything.
        on_this_computer(&posted).map_err(|err| {
            error(
                err.code,
                format!(
                    "app.submit sends only to a market on this computer for now: {}",
                    err.message
                ),
            )
        })?;
        let app = &params.app;
        let packed = self.packed(app, &params.id, &params.tried)?;
        if packed.sha256 != params.sha256 {
            return Err(error(
                ErrorCode::InvalidParams,
                format!(
                    "{app} packs as the bundle {}, not the one looked at: export it again and look at what it holds before it is sent",
                    packed.sha256
                ),
            ));
        }
        let trial = &packed.trial;
        let submission = MarketSubmission {
            format: MarketSubmissionFormat::DeskSubmission1,
            sha256: packed.sha256.clone(),
            tried: params.tried.clone(),
            trial: MarketSubmissionTrial {
                report: trial.report.clone(),
                picture: trial.png.as_ref().map(|png| STANDARD.encode(png)),
                width: trial.png.as_ref().map(|_| u64::from(trial.width)),
                height: trial.png.as_ref().map(|_| u64::from(trial.height)),
            },
            desk: self.about.version(),
            bundle: packed.bundle.clone(),
        };
        let body = serde_json::to_vec(&submission)
            .map_err(|e| error(ErrorCode::Internal, e.to_string()))?;
        let headers = BTreeMap::from([
            ("content-type".to_owned(), "application/json".to_owned()),
            ("accept".to_owned(), "application/json".to_owned()),
        ]);
        let request = Request {
            url: posted.clone(),
            method: Method::Post,
            headers,
            body: Some(body),
            timeout: Some(WAIT),
            allowed_hosts: Vec::new(),
        };
        let response = fetch_loopback(&request, ANSWER_MAX).map_err(sys_error)?;
        let answer = answer_of(&posted, response.status, &response.body)?;
        if answer.state != MarketSubmissionState::Refused {
            let read = (answer.id.as_deref(), answer.sha256.as_deref());
            if read != (Some(params.id.as_str()), Some(packed.sha256.as_str())) {
                return Err(failed(format!(
                    "{posted} answered for another bundle than the one sent ({} {})",
                    read.0.unwrap_or("no id"),
                    read.1.unwrap_or("no sha256")
                )));
            }
        }
        json(AppSubmitResult {
            id: params.id,
            sha256: packed.sha256,
            size: u64::try_from(packed.bundle.len()).unwrap_or(u64::MAX),
            posted,
            state: answer.state,
            version: answer.version,
            reasons: answer.reasons,
        })
    }
}

/// Whether `market` is a market's address (AppSubmitParams): http or https, ending in `/`, without
/// a query, a fragment or a space.
fn market_address(market: &str) -> bool {
    let scheme = market
        .strip_prefix("http://")
        .or_else(|| market.strip_prefix("https://"));
    scheme.is_some_and(|rest| !rest.starts_with('/') && rest.len() > 1)
        && market.ends_with('/')
        && market.len() <= 2048
        && !market.contains(['?', '#', '\\'])
        && !market.chars().any(char::is_whitespace)
}

/// The market's answer as a MarketSubmissionResult, or why it is none: a redirect, which is not
/// followed, another status than 200, or a body of another shape.
fn answer_of(
    posted: &str,
    status: u16,
    body: &[u8],
) -> Result<MarketSubmissionResult, BridgeError> {
    if (300..400).contains(&status) {
        return Err(failed(format!(
            "{posted} answered with a redirect ({status}), which a submission does not follow"
        )));
    }
    if status != 200 {
        return Err(failed(format!("{posted} answered {status}")));
    }
    let not = |why: String| {
        failed(format!(
            "{posted} did not answer a submission's result: {why}"
        ))
    };
    let mut answer: MarketSubmissionResult =
        serde_json::from_slice(body).map_err(|e| not(e.to_string()))?;
    match answer.state {
        MarketSubmissionState::Refused => {
            let reasons = answer.reasons.take().unwrap_or_default();
            let kept: Vec<String> = reasons
                .iter()
                .map(|reason| reason.trim())
                .filter(|reason| !reason.is_empty())
                .take(REASONS)
                .map(|reason| reason.chars().take(REASON_CHARS).collect())
                .collect();
            if kept.is_empty() {
                return Err(not("a refusal without its reasons".to_owned()));
            }
            answer.reasons = Some(kept);
        }
        _ => {
            let version = answer.version.as_deref();
            if answer.id.is_none() || answer.sha256.is_none() || version.is_none_or(str::is_empty) {
                return Err(not("no id, version and sha256 of what it read".to_owned()));
            }
            answer.reasons = None;
        }
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::{answer_of, market_address};
    use desk_bridge::MarketSubmissionState;

    const AT: &str = "http://127.0.0.1:8790/submissions";

    #[test]
    fn an_answer_is_a_result_with_status_200_and_no_redirect() {
        let listed =
            br#"{"state":"listed","id":"acme.todo","version":"0.1.0","sha256":"ab","extra":1}"#;
        assert_eq!(
            answer_of(AT, 200, listed).unwrap().state,
            MarketSubmissionState::Listed
        );
        let refused = br#"{"state":"refused","reasons":["  taken  ", ""]}"#;
        let answer = answer_of(AT, 200, refused).unwrap();
        assert_eq!(answer.reasons.unwrap(), ["taken"]);
        for (status, body, words) in [
            (307, &b""[..], "redirect"),
            (302, &b""[..], "redirect"),
            (500, &b"{}"[..], "answered 500"),
            (200, &b"<html>"[..], "did not answer"),
            (
                200,
                &br#"{"state":"refused","reasons":[" "]}"#[..],
                "without its reasons",
            ),
            (
                200,
                &br#"{"state":"held","id":"acme.todo"}"#[..],
                "no id, version",
            ),
            (200, &br#"{"state":"gone"}"#[..], "did not answer"),
        ] {
            let message = answer_of(AT, status, body).unwrap_err().message;
            assert!(message.contains(words), "{status}: {message}");
        }
    }

    #[test]
    fn a_market_is_an_http_address_ending_in_a_slash() {
        for market in [
            "http://127.0.0.1:8790/",
            "https://[::1]/market/",
            "http://localhost/",
        ] {
            assert!(market_address(market), "{market}");
        }
        for market in [
            "http://127.0.0.1/submit",
            "ftp://127.0.0.1/",
            "file:///tmp/",
            "http:///",
            "http://127.0.0.1/?a=/",
            "http://127.0.0.1/#/",
            "http://127.0.0.1/a b/",
        ] {
            assert!(!market_address(market), "{market}");
        }
    }

    #[test]
    fn a_long_refusal_is_kept_short() {
        let reasons: Vec<String> = (0..30)
            .map(|n| format!("{n} {}", "x".repeat(900)))
            .collect();
        let body =
            serde_json::to_vec(&serde_json::json!({ "state": "refused", "reasons": reasons }))
                .unwrap();
        let kept = answer_of(AT, 200, &body).unwrap().reasons.unwrap();
        assert_eq!(kept.len(), 20);
        assert!(kept.iter().all(|reason| reason.chars().count() == 500));
    }
}
