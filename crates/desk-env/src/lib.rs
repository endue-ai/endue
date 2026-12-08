//! Every environment variable the desk reads, in one table (#922).

/// One environment variable.
pub struct Var {
    pub name: &'static str,
    pub who: Who,
}

/// Whom a variable is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Who {
    Person,
}

/// Every variable.
pub fn table() -> impl Iterator<Item = &'static Var> {
    [].iter()
}

/// The table as a page.
pub fn page() -> String {
    String::new()
}
