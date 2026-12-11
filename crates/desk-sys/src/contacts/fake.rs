//! Contacts in memory, for tests: an authorization that `request_access` changes as the person
//! would, and a count of the reads that reached the data.

use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use super::{Authorization, Contact, ContactsSource, Fields, denied, sort};
use crate::Error;

pub struct FakeContacts {
    authorization: Mutex<Authorization>,
    answer: Authorization,
    contacts: Vec<Contact>,
    reads: AtomicUsize,
    asked: AtomicUsize,
}

impl FakeContacts {
    /// A source that was allowed, with no contacts.
    pub fn new() -> Self {
        Self {
            authorization: Mutex::new(Authorization::Authorized),
            answer: Authorization::Authorized,
            contacts: Vec::new(),
            reads: AtomicUsize::new(0),
            asked: AtomicUsize::new(0),
        }
    }

    pub fn with_authorization(self, authorization: Authorization) -> Self {
        *self.authorization.lock().unwrap_or_else(|e| e.into_inner()) = authorization;
        self
    }

    /// What `request_access` answers when the person was never asked.
    pub fn with_answer(mut self, answer: Authorization) -> Self {
        self.answer = answer;
        self
    }

    /// The contacts, with every field; `contacts` leaves out what its caller did not ask for.
    pub fn with_contacts(mut self, contacts: Vec<Contact>) -> Self {
        self.contacts = contacts;
        self
    }

    /// How many reads reached the data.
    pub fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }

    /// How many times the OS prompt was shown.
    pub fn asked(&self) -> usize {
        self.asked.load(Ordering::SeqCst)
    }
}

impl Default for FakeContacts {
    fn default() -> Self {
        Self::new()
    }
}

impl ContactsSource for FakeContacts {
    fn authorization(&self) -> Authorization {
        *self.authorization.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        let mut authorization = self.authorization.lock().unwrap_or_else(|e| e.into_inner());
        if *authorization == Authorization::NotDetermined {
            self.asked.fetch_add(1, Ordering::SeqCst);
            *authorization = self.answer;
        }
        Ok(*authorization)
    }

    fn contacts(&self, fields: Fields) -> Result<Vec<Contact>, Error> {
        let authorization = self.authorization();
        if !authorization.can_read() {
            return Err(denied(authorization));
        }
        self.reads.fetch_add(1, Ordering::SeqCst);
        let mut found: Vec<Contact> = self
            .contacts
            .iter()
            .cloned()
            .map(|mut contact| {
                if !fields.notes {
                    contact.note = None;
                }
                if !fields.birthdays {
                    contact.birthday = None;
                }
                if !fields.photos {
                    contact.photo = None;
                }
                contact
            })
            .collect();
        sort(&mut found);
        Ok(found)
    }
}
