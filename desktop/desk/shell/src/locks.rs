//! The shell's locks that are taken while another is held, in the order they are taken in (#925): one
//! is taken only under locks of a lower rank. `docs/shell-locks.md` says what each guards and how to
//! add one.

use desk_handoff::Rank;

macro_rules! ranks {
    ($($rank:literal $lock:ident,)*) => {
        $(
            pub enum $lock {}

            impl Rank for $lock {
                const RANK: u16 = $rank;
                const NAME: &'static str = stringify!($lock);
            }
        )*

        #[cfg(test)]
        const RANKS: &[(u16, &str)] = &[$(($rank, stringify!($lock)),)*];
    };
}

ranks! {
    10 Dialog,
    20 StopKey,
    30 UpdateOffer,
    40 PoppedOut,
    50 Raised,
    60 AppKeys,
    70 Composed,
    80 WebHost,
    90 NativeHost,
    100 Relay,
    110 View,
    120 CopyWake,
    130 OpensOut,
    140 Manifests,
    150 Keymap,
    160 KeyHanded,
    170 PumpCounts,
    180 PumpSchedule,
    190 PumpLoop,
    200 PumpThread,
    210 Trace,
}

#[cfg(test)]
#[path = "locks_tests.rs"]
mod tests;
