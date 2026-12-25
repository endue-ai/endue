//! The table. A variable is added to the list of whom it is for, in order of its name, with what it
//! does as its comment and what holds while it is unset as its value.

use crate::Var;

macro_rules! variables {
    ($who:ident, $table:ident: $(
        $(#[doc = $what:literal])+
        $name:ident: $kind:ident $([$($word:literal),+])? $(= $default:literal)?;
    )+) => {
        $(
            $(#[doc = $what])+
            #[allow(non_upper_case_globals, reason = "a constant has its variable's name")]
            pub const $name: crate::$kind = crate::$kind(crate::Var::new(
                stringify!($name),
                crate::Kind::$kind,
                &[$($($word),+)?],
                concat!($($default)?),
                crate::Who::$who,
                concat!($($what),+),
            ));
        )+

        pub(super) const $table: &[crate::Var] = &[$($name.0),+];
    };
}

mod desk;
mod for_tests;
mod system;

pub use desk::*;
pub use for_tests::*;
pub use system::*;

/// Every variable: by whom it is for, then by name.
pub fn table() -> impl Iterator<Item = &'static Var> {
    [
        desk::PERSON,
        desk::DEVELOPMENT,
        for_tests::TESTS,
        desk::BUILD,
        desk::CHILD,
        system::SYSTEM,
    ]
    .into_iter()
    .flatten()
}
