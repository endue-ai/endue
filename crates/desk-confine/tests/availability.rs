//! What confines a process on this system (ADR 0505).

use desk_confine::{Availability, availability};

#[test]
fn availability_names_the_mechanism_or_no_isolation() {
    if cfg!(target_os = "macos") {
        assert_eq!(availability(), Availability::Seatbelt);
    } else {
        assert_eq!(availability(), Availability::None);
        assert!(Availability::None.describe().starts_with("no isolation"));
    }
}
