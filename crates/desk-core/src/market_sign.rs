//! The signed app markets (ADR 0836): the markets whose keys the desk ships, and the check an index
//! or a withdrawn list from one passes before the desk reads it. A market signs each file with
//! minisign (a prehashed Ed25519 signature, `<file>.minisig` beside it); the signature's trusted
//! comment names the file (`file:index.json`) and the time it was signed (`timestamp:<seconds>`),
//! and the desk refuses one older than the last it accepted from that market, so an old index
//! replayed by a network in between does not undo a withdrawal or an update.

use minisign_verify::{PublicKey, Signature};
use serde::Deserialize;

/// A market whose index the desk reads only signed: its URL prefix and the keys it may sign with
/// (the current one and the next, so a key can change without a release in between).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignedMarket {
    pub prefix: String,
    pub keys: Vec<String>,
}

impl SignedMarket {
    /// The market whose index is at `index`, signed with one of `keys` (public keys with commas
    /// between them): everything in the index's folder. None without a key or a folder.
    pub fn at(index: &str, keys: &str) -> Option<Self> {
        let prefix = index[..=index.rfind('/')?].to_owned();
        let keys: Vec<String> = keys
            .split(',')
            .map(str::trim)
            .filter(|key| !key.is_empty())
            .map(str::to_owned)
            .collect();
        (!prefix.ends_with("//") && !keys.is_empty()).then_some(Self { prefix, keys })
    }
}

/// The signed markets every build ships keys for: none yet. The production market
/// (`https://apps.endue.ai/`) joins with its keys when it opens; until then a release lists no app
/// market. A development build adds the one its environment names (`DESK_APP_MARKET` with
/// `DESK_APP_MARKET_KEY`), so no other market's key is in a release. How keys are made, changed and
/// given up: `docs/security/market-signing-keys.md`, whose table follows this list.
pub(crate) fn shipped() -> Vec<SignedMarket> {
    Vec::new()
}

/// The signed market `url` belongs to: under its prefix, with no step that leaves it.
pub(crate) fn signed_for<'a>(markets: &'a [SignedMarket], url: &str) -> Option<&'a SignedMarket> {
    markets
        .iter()
        .find(|m| crate::marketplace::under(url, &m.prefix))
}

/// Check `bytes` against `signature` (a `.minisig` file): signed by one of `keys`, for `file`, and no
/// older than `not_before`. The time it was signed, or why the desk does not read it.
pub(crate) fn check(
    bytes: &[u8],
    signature: &str,
    keys: &[String],
    file: &str,
    not_before: u64,
) -> Result<u64, String> {
    let signature = Signature::decode(signature)
        .map_err(|e| format!("its signature is not a minisign signature ({e})"))?;
    // A legacy (not prehashed) signature is refused: the market signs prehashed, as minisign does.
    let signed = keys
        .iter()
        .filter_map(|key| PublicKey::from_base64(key).ok())
        .any(|key| key.verify(bytes, &signature, false).is_ok());
    if !signed {
        return Err("its signature does not match any key this desk has for the market".into());
    }
    // The trusted comment is read only now: the signature covers it.
    let comment = signature.trusted_comment();
    let field = |name: &str| comment.split('\t').find_map(|f| f.strip_prefix(name));
    match field("file:") {
        Some(named) if named == file => {}
        named => {
            let named = named.unwrap_or("no file");
            return Err(format!("its signature is for {named}, not {file}"));
        }
    }
    let Some(time) = field("timestamp:").and_then(|t| t.parse::<u64>().ok()) else {
        return Err("its signature names no time".into());
    };
    if time < not_before {
        return Err(format!(
            "it is older than the one this desk already read (signed at {time}, read {not_before})"
        ));
    }
    Ok(time)
}

/// How far ahead of this computer's clock a signed file may be dated: more is refused (ADR 0915).
const MOST_AHEAD: u64 = 24 * 60 * 60;

/// Why `file` signed at `time` is refused when it is more than a day ahead of `now`, both in
/// seconds since the Unix epoch: words that name both times and this computer's clock.
pub(crate) fn ahead(file: &str, time: u64, now: u64) -> Option<String> {
    (time > now.saturating_add(MOST_AHEAD)).then(|| {
        let (signed, clock) = (crate::time::rfc3339(time), crate::time::rfc3339(now));
        let file = match file {
            "index.json" => "its index",
            "withdrawn.json" => "its withdrawn list",
            other => other,
        };
        format!(
            "{file} is signed at {signed}, more than a day ahead of this computer's clock ({clock}): \
             check this computer's date and time"
        )
    })
}

/// A market's list of withdrawn versions (`withdrawn.json`, `desk-market-withdrawn/1`).
#[derive(Debug, Clone, Default, Deserialize)]
pub(crate) struct Withdrawn {
    #[serde(default)]
    pub(crate) versions: Vec<WithdrawnVersion>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct WithdrawnVersion {
    pub(crate) id: String,
    pub(crate) version: String,
    pub(crate) sha256: String,
    #[serde(default)]
    pub(crate) reason: String,
}

/// A withdrawn list's bytes, or why not.
pub(crate) fn read_withdrawn(bytes: &[u8]) -> Result<Withdrawn, String> {
    #[derive(Deserialize)]
    struct File {
        format: String,
        #[serde(flatten)]
        list: Withdrawn,
    }
    let file: File =
        serde_json::from_slice(bytes).map_err(|e| format!("not a withdrawn list: {e}"))?;
    if file.format != "desk-market-withdrawn/1" {
        return Err(format!("not a withdrawn list: format {}", file.format));
    }
    Ok(file.list)
}

impl Withdrawn {
    /// The withdrawn version whose bundle has `sha256`.
    pub(crate) fn find(&self, sha256: &str) -> Option<&WithdrawnVersion> {
        self.versions
            .iter()
            .find(|v| v.sha256.eq_ignore_ascii_case(sha256))
    }
}

#[cfg(test)]
mod tests {
    use super::{SignedMarket, shipped, signed_for};

    #[test]
    fn no_market_is_trusted_that_the_environment_does_not_name() {
        assert_eq!(shipped(), []);
    }

    #[test]
    fn a_market_the_environment_names_is_its_indexs_folder_with_its_keys() {
        let index = "https://apps.example.test/desk/index.json";
        let market = SignedMarket::at(index, " RWQone, RWQtwo ,").unwrap();
        assert_eq!(market.prefix, "https://apps.example.test/desk/");
        assert_eq!(market.keys, ["RWQone", "RWQtwo"]);
        assert!(signed_for(&[market], index).is_some());
        for (index, keys) in [
            (index, ""),
            (index, " , "),
            ("https://apps.example.test", "RWQone"),
            ("index.json", "RWQone"),
            ("", "RWQone"),
        ] {
            assert_eq!(SignedMarket::at(index, keys), None, "{index} {keys}");
        }
    }

    #[test]
    fn a_url_belongs_to_a_signed_market_only_under_its_prefix() {
        let markets = vec![SignedMarket {
            prefix: "https://apps.example.test/".into(),
            keys: vec![],
        }];
        assert!(signed_for(&markets, "https://apps.example.test/index.json").is_some());
        for out in [
            "https://apps.example.test.evil/index.json",
            "https://apps.example.test/../index.json",
            "https://apps.example.test/a//index.json",
            "https://apps.example.test/index.json?x=1",
            "http://apps.example.test/index.json",
        ] {
            assert!(signed_for(&markets, out).is_none(), "{out}");
        }
    }
}
