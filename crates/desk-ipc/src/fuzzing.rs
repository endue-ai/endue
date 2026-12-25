//! What must hold for any bytes on the desk socket (#927). The property tests check it here, and the
//! fuzz target in `fuzz/` as it searches for bytes it does not hold for.

use crate::wire::{self, Asked, Incoming};

/// A line, as the desk reads it and as its client does.
pub fn line(bytes: &[u8]) {
    let asked = wire::request(bytes);
    assert_eq!(asked.is_none(), bytes.trim_ascii().is_empty());
    let asked = match asked {
        None => None,
        Some(Asked::Bridge(request)) => wire::request_line(&request).ok(),
        Some(Asked::Agent { id, agent }) => Some(wire::agent_line(id, &agent)),
        Some(Asked::Invalid(answer) | Asked::Foreign(answer)) => wire::answer_line(&answer),
    };
    let came = match wire::incoming(String::from_utf8_lossy(bytes).into_owned()) {
        Ok(Incoming::Answer(answer, _)) => wire::answer_line(&answer),
        Ok(Incoming::Event(event, _)) => wire::event_line(&event),
        Ok(Incoming::Skipped) => None,
        Err(why) => Some(why.to_string()),
    };
    // Neither is larger than the line, but for words of the desk's own, and for a character that is
    // written longer, as six.
    for read in [asked, came].into_iter().flatten() {
        assert!(read.len() <= 6 * bytes.len() + 4096, "{read}");
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time, vectors};

    #[test]
    fn any_line_is_read() {
        let kinds = ["BridgeRequest", "BridgeResponse", "BridgeEvent"];
        let mut lines = vectors("bridge/v0/vectors/valid", &kinds);
        let agent = r#"{"id":1,"method":"socket.agent","params":{"agent":"claude"}}"#;
        lines.push(agent.into());
        hold(&lines, super::line);
    }

    #[test]
    fn a_long_line_is_read_in_time() {
        let nested = "[".repeat(1 << 20);
        let names: String = (0..1 << 17).map(|n| format!("\"{n:06}\":0,")).collect();
        let wide = format!(r#"{{{names}"id":1,"method":"fs.read","params":{{}}}}"#);
        in_time(move || [nested, wide].map(|long| super::line(long.as_bytes())));
    }
}
