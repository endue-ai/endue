//! The person's contacts (ED-11), read only: who they are (a display name), their addresses, numbers
//! and organisation, and, only when the caller asks for each, their note, birthday and photo.
//! desk-core checks the Desk grant; here a source refuses with `permission_denied` until the OS
//! grants access, without reaching the OS store. `os()` is the Contacts framework on macOS and
//! `unsupported` elsewhere; `fake` is a source in memory for tests, here and in the crates above.

#[cfg(target_os = "macos")]
mod cnstore;
pub mod fake;

use crate::{Error, ErrorCode};

/// Whether the OS lets Desk read contacts; `CNAuthorizationStatus` by name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Authorization {
    /// Never asked: `request_access` shows the OS prompt.
    NotDetermined,
    /// The person said no; only System Settings changes it.
    Denied,
    /// A policy (parental controls, MDM) forbids access.
    Restricted,
    /// Every contact may be read.
    Authorized,
    /// The contacts the person picked may be read (macOS 15's limited access).
    Limited,
}

impl Authorization {
    /// Whether a source may read with this authorization.
    pub fn can_read(self) -> bool {
        matches!(self, Self::Authorized | Self::Limited)
    }
}

/// The fields beyond name, addresses, numbers and organisation that a read brings; all off unless
/// the person turned each on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Fields {
    pub notes: bool,
    pub birthdays: bool,
    pub photos: bool,
}

/// One contact.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Contact {
    pub id: String,
    /// The name as the OS writes it for the person's locale; the organisation, or the first address
    /// or number, when it has none.
    pub name: String,
    pub emails: Vec<String>,
    pub phones: Vec<String>,
    pub org: Option<String>,
    /// Only with `Fields::notes`.
    pub note: Option<String>,
    /// `YYYY-MM-DD`, or `--MM-DD` without a year; only with `Fields::birthdays`.
    pub birthday: Option<String>,
    /// A PNG or JPEG thumbnail; only with `Fields::photos`.
    pub photo: Option<Vec<u8>>,
}

/// A source of contacts. A read reaches the backend only once the OS lets Desk read; until then it
/// answers `permission_denied`.
pub trait ContactsSource: Send + Sync {
    /// The current authorization. Never prompts.
    fn authorization(&self) -> Authorization;
    /// Ask the OS for access, showing its prompt if the person was never asked, and block until it
    /// answers. Returns the authorization afterwards.
    fn request_access(&self) -> Result<Authorization, Error>;
    /// Every contact the OS lets Desk read, ordered by name, with `fields` and nothing more.
    fn contacts(&self, fields: Fields) -> Result<Vec<Contact>, Error>;
}

/// The OS source: the Contacts framework on macOS.
#[cfg(target_os = "macos")]
pub fn os() -> Result<Box<dyn ContactsSource>, Error> {
    Ok(Box::new(cnstore::Store::new()))
}

/// The OS source: none off macOS yet.
#[cfg(not(target_os = "macos"))]
pub fn os() -> Result<Box<dyn ContactsSource>, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        "contacts are read on macOS only",
    ))
}

/// The `permission_denied` a read answers before reaching its backend.
pub(crate) fn denied(authorization: Authorization) -> Error {
    Error::new(
        ErrorCode::PermissionDenied,
        format!("reading contacts needs the OS's access; it is {authorization:?}"),
    )
}

/// Order by name, then id, as `contacts` promises.
pub(crate) fn sort(contacts: &mut [Contact]) {
    contacts.sort_by(|a, b| {
        let key = |c: &Contact| c.name.to_lowercase();
        key(a).cmp(&key(b)).then_with(|| a.id.cmp(&b.id))
    });
}

/// The name a contact without one shows: its organisation, else its first address or number.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) fn fallback_name(contact: &Contact) -> String {
    contact
        .org
        .clone()
        .or_else(|| contact.emails.first().cloned())
        .or_else(|| contact.phones.first().cloned())
        .unwrap_or_default()
}
