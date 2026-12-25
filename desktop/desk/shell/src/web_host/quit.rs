//! The desk quits: every browser the host has closes, and the host makes no more. The desk's page
//! closes last and sees its windows' pages go: it opens them anew (ADR 0201, `window-pages.ts`), and
//! a browser made then would never close, so the desk would never end.

use cef::*;

use super::WebHost;
use super::lifecycle::State;

impl WebHost {
    /// Close every browser (the desk quits); `browsers` says how many are still open.
    pub fn close_all(&self) {
        let hosts: Vec<BrowserHost> = {
            let mut inner = self.inner();
            inner.quits = true;
            for record in inner.records.values_mut() {
                record.state = State::Gone;
            }
            inner
                .records
                .values()
                .filter_map(|r| r.browser.as_ref()?.host())
                .collect()
        };
        for host in hosts {
            host.close_browser(1);
        }
    }

    /// How many browsers are open.
    pub fn browsers(&self) -> usize {
        self.inner()
            .records
            .values()
            .filter(|r| r.browser.is_some())
            .count()
    }

    /// Whether the desk quits.
    pub(super) fn quits(&self) -> bool {
        self.inner().quits
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contained::fakes::FakeBrowser;
    use crate::web_host::failed::tests::{quiet_host, show_live};
    use crate::web_host::window_pages::surface_of;

    #[test]
    fn a_desk_that_quits_opens_no_windows_page_anew() {
        let (host, page) = (quiet_host(), FakeBrowser::new(-31));
        show_live(&host, &surface_of("notes"), Some(&page));
        host.close_all();
        assert_eq!(page.asked.taken(), ["close 1"]);
        let (mut info, mut settings) = (WindowInfo::default(), BrowserSettings::default());
        let anew = host.window_page("notes", (4, 4), &mut info, &mut settings);
        assert!(anew.is_none());
        host.window_page_closed(&surface_of("notes"), -31);
        assert_eq!(host.browsers(), 0);
    }

    #[test]
    fn a_windows_page_asked_for_before_the_desk_quits_and_made_after_closes() {
        let (host, page) = (quiet_host(), FakeBrowser::new(-32));
        show_live(&host, &surface_of("notes"), None);
        host.close_all();
        host.adopted(&surface_of("notes"), &page.browser);
        assert_eq!(page.asked.taken(), ["close 1"]);
        host.window_page_closed(&surface_of("notes"), -32);
        assert_eq!(host.browsers(), 0);
    }
}
