//! What a kept connection does not outlive (ADR 0981): the computer's sleep, and a change of its
//! network. Nobody tells the desk of either: the other end is gone, and a request that goes on such
//! a connection waits for an answer that never comes.

use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, UdpSocket};
use std::time::{Duration, Instant, SystemTime};

/// How far the clock may run ahead of the time the desk ran before the computer is taken to have
/// slept in between.
const ASLEEP: Duration = Duration::from_secs(10);
/// An address of each kind that nobody has (RFC 5737, RFC 3849): the way to it is the way out.
const OUT_THERE: [IpAddr; 2] = [
    IpAddr::V4(Ipv4Addr::new(192, 0, 2, 1)),
    IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1)),
];

/// When and where the desk was: the time by its own running, and by the clock, which goes on while
/// the computer sleeps, and the addresses its connections go out from, of each kind.
#[derive(Clone, Debug)]
pub(crate) struct Here {
    ran: Instant,
    clock: SystemTime,
    from: [Option<IpAddr>; 2],
}

impl Here {
    pub(crate) fn now() -> Self {
        Self {
            ran: Instant::now(),
            clock: SystemTime::now(),
            from: OUT_THERE.map(|there| from(there).ok()),
        }
    }

    /// Whether the computer has been awake, and on the same network, since it was at `last`.
    pub(crate) fn still(&self, last: &Self) -> bool {
        let ran = self.ran.saturating_duration_since(last.ran);
        // A clock set back says nothing.
        let passed = self.clock.duration_since(last.clock).unwrap_or(ran);
        passed <= ran + ASLEEP && self.from == last.from
    }

    /// Here, had the computer slept for `slept` since.
    #[cfg(test)]
    pub(crate) fn before_sleeping(&self, slept: Duration) -> Self {
        Self {
            clock: self.clock - slept,
            ..self.clone()
        }
    }
}

/// The address of this computer that a connection to `there` goes out from. Nothing is sent: a UDP
/// socket that is told where to only finds its way.
fn from(there: IpAddr) -> io::Result<IpAddr> {
    let any: IpAddr = match there {
        IpAddr::V4(_) => Ipv4Addr::UNSPECIFIED.into(),
        IpAddr::V6(_) => Ipv6Addr::UNSPECIFIED.into(),
    };
    let socket = UdpSocket::bind((any, 0))?;
    socket.connect((there, 443))?;
    Ok(socket.local_addr()?.ip())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: Duration = Duration::from_secs(60);

    /// The same place, once the desk ran `ran` more and the clock says `passed` later.
    fn later(here: &Here, ran: Duration, passed: Duration) -> Here {
        Here {
            ran: here.ran + ran,
            clock: here.clock + passed,
            ..here.clone()
        }
    }

    #[test]
    fn a_computer_that_slept_is_not_still_here() {
        let last = Here::now();
        assert!(Here::now().still(&last));
        assert!(later(&last, MINUTE, MINUTE).still(&last));
        assert!(
            later(&last, MINUTE, MINUTE + ASLEEP).still(&last),
            "a clock set right"
        );
        assert!(!later(&last, MINUTE, MINUTE * 60).still(&last));
        assert!(!later(&last, Duration::ZERO, MINUTE).still(&last));
        // A clock set back: the desk ran on, which is all that is known.
        assert!(later(&last, MINUTE * 60, MINUTE).still(&last));
        assert!(last.still(&later(&last, Duration::ZERO, MINUTE * 60)));
    }

    #[test]
    fn another_network_is_not_here() {
        let v4 = |last| Some(IpAddr::V4(Ipv4Addr::new(192, 168, 0, last)));
        let v6 = Some(IpAddr::V6(Ipv6Addr::LOCALHOST));
        let on = |from| Here {
            from,
            ..Here::now()
        };
        let home = on([v4(7), None]);
        assert!(on([v4(7), None]).still(&home));
        for elsewhere in [[v4(8), None], [None, None], [v4(7), v6], [None, v6]] {
            assert!(!on(elsewhere).still(&home), "{elsewhere:?}");
        }
        // No network before and none now: nothing changed.
        assert!(on([None, None]).still(&on([None, None])));
    }

    #[test]
    fn where_connections_go_out_from_is_found_without_a_network_too() {
        let loopback = IpAddr::V4(Ipv4Addr::LOCALHOST);
        assert_eq!(from(loopback).unwrap(), loopback);
        assert_eq!(Here::now().from, Here::now().from);
    }
}
