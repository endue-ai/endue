//! Bringing an app to the front where asking is not enough (ADR 0899). From macOS 14 an app that is
//! not in front itself is told yes and nothing comes, and Eris acts from behind from her second app
//! on, since her first is before the desk by then. So each way of asking is looked at for a while,
//! and the next follows when nothing came of it. The macOS driver says how each is asked.

use std::time::Duration;

use crate::pace::{Clock, within};

/// How often the app is looked for in front.
const STEP: Duration = Duration::from_millis(15);
/// How long an app that was just opened may take to come by itself.
const BY_ITSELF: Duration = Duration::from_millis(500);

/// A way to ask for an app in front.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Way {
    /// `activateWithOptions:`, heeded from the app in front, and from any app before macOS 14.
    Activate,
    /// The app's own `AXFrontmost`, with the grant for Accessibility. All its windows come along.
    Frontmost,
    /// Launch Services, which opens an app that runs by bringing it forward, as its Dock icon does.
    Open,
}

impl Way {
    /// How long the app may take to come once asked for.
    fn wait(self) -> Duration {
        Duration::from_millis(match self {
            Way::Activate => 250,
            Way::Frontmost => 600,
            Way::Open => 1000,
        })
    }
}

/// The app that is to come to the front.
pub(crate) trait Called {
    /// Ask for it by `way`; whether it could be asked for so at all.
    fn ask(&self, way: Way) -> bool;
    /// Whether the system has it in front.
    fn in_front(&self) -> bool;
    /// Whether it says so itself, for a program that the system's word reaches late.
    fn says_so(&self) -> bool;
}

fn came(app: &dyn Called, wait: Duration, clock: &dyn Clock) -> bool {
    within(clock, wait, STEP, &mut || app.in_front()) || app.says_so()
}

/// Ask for the app one way after another until it came; whether it did. `heeded` is whether the
/// system heeds a plain ask of this process's: one it does not comes after the app's own attribute.
pub(crate) fn bring(app: &dyn Called, heeded: bool, clock: &dyn Clock) -> bool {
    let ways = if heeded {
        [Way::Activate, Way::Frontmost, Way::Open]
    } else {
        [Way::Frontmost, Way::Activate, Way::Open]
    };
    ways.into_iter()
        .any(|way| app.ask(way) && came(app, way.wait(), clock))
}

/// Whether an app that was just opened is in front. One that stayed behind is asked for once more,
/// unless `moved_on` says that the person went to another app meanwhile.
pub(crate) fn settle(app: &dyn Called, moved_on: &dyn Fn() -> bool, clock: &dyn Clock) -> bool {
    came(app, BY_ITSELF, clock)
        || (!moved_on() && app.ask(Way::Frontmost) && came(app, Way::Frontmost.wait(), clock))
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;
    use crate::fake::FakeClock;

    const MS: Duration = Duration::from_millis(1);

    /// An app that comes some time after it is asked for one of these ways, and tells what it was
    /// asked and when.
    #[derive(Default)]
    struct App {
        clock: FakeClock,
        comes_by: Vec<(Way, Duration)>,
        refuses: Vec<Way>,
        /// It says that it is in front, and the system does not.
        alone: bool,
        due: RefCell<Option<Duration>>,
        asked: RefCell<Vec<(Way, u128)>>,
    }

    impl App {
        fn that_comes(way: Way, after: u32) -> Self {
            Self {
                comes_by: vec![(way, MS * after)],
                ..Self::default()
            }
        }

        fn here(&self) -> bool {
            self.due.borrow().is_some_and(|at| self.clock.now() >= at)
        }

        /// The ways asked, and the milliseconds that had passed at each.
        fn asked(&self) -> Vec<(Way, u128)> {
            self.asked.borrow().clone()
        }

        fn ms(&self) -> u128 {
            self.clock.now().as_millis()
        }
    }

    impl Called for App {
        fn ask(&self, way: Way) -> bool {
            if self.refuses.contains(&way) {
                return false;
            }
            self.asked.borrow_mut().push((way, self.ms()));
            if let Some((_, after)) = self.comes_by.iter().find(|(by, _)| *by == way) {
                *self.due.borrow_mut() = Some(self.clock.now() + *after);
            }
            true
        }

        fn in_front(&self) -> bool {
            self.here() && !self.alone
        }

        fn says_so(&self) -> bool {
            self.here()
        }
    }

    #[test]
    fn the_way_that_brings_it_is_the_last_one_asked() {
        let app = App::that_comes(Way::Activate, 40);
        assert!(bring(&app, true, &app.clock));
        assert_eq!(app.asked(), [(Way::Activate, 0)]);
        assert!(app.ms() < 60, "nothing is waited for once it is there");
    }

    #[test]
    fn a_yes_that_brings_nothing_is_followed_by_the_next_way() {
        let app = App::that_comes(Way::Open, 300);
        assert!(bring(&app, true, &app.clock));
        assert_eq!(
            app.asked(),
            [(Way::Activate, 0), (Way::Frontmost, 250), (Way::Open, 850)]
        );
        assert!((1150..1170).contains(&app.ms()), "{} ms", app.ms());
    }

    #[test]
    fn from_behind_the_apps_own_attribute_comes_before_a_plain_ask() {
        let app = App::that_comes(Way::Frontmost, 30);
        assert!(bring(&app, false, &app.clock));
        assert_eq!(app.asked(), [(Way::Frontmost, 0)]);
        assert!(app.ms() < 50, "{} ms", app.ms());
    }

    #[test]
    fn a_way_that_cannot_be_asked_costs_no_time() {
        let app = App {
            refuses: vec![Way::Frontmost],
            ..App::that_comes(Way::Open, 0)
        };
        assert!(bring(&app, false, &app.clock));
        assert_eq!(app.asked(), [(Way::Activate, 0), (Way::Open, 250)]);
        let none = App {
            refuses: vec![Way::Activate, Way::Frontmost, Way::Open],
            ..App::default()
        };
        assert!(!bring(&none, true, &none.clock));
        assert_eq!((none.asked(), none.ms()), (Vec::new(), 0));
    }

    #[test]
    fn an_app_that_never_comes_is_given_up_in_two_seconds() {
        let app = App::default();
        assert!(!bring(&app, false, &app.clock));
        assert_eq!(app.asked().len(), 3, "each way once");
        assert_eq!(app.ms(), 1850);
    }

    #[test]
    fn an_app_that_comes_as_the_wait_ends_is_not_asked_again() {
        let app = App::that_comes(Way::Activate, 250);
        assert!(bring(&app, true, &app.clock));
        assert_eq!(app.asked(), [(Way::Activate, 0)]);
    }

    #[test]
    fn its_own_word_is_taken_where_the_systems_does_not_come() {
        let app = App {
            alone: true,
            ..App::that_comes(Way::Activate, 20)
        };
        assert!(bring(&app, true, &app.clock));
        assert_eq!(app.asked(), [(Way::Activate, 0)]);
        assert_eq!(app.ms(), 250, "the system's is waited for first");
    }

    #[test]
    fn an_opened_app_is_asked_for_once_when_it_stayed_behind() {
        let app = App::that_comes(Way::Frontmost, 20);
        assert!(settle(&app, &|| false, &app.clock));
        assert_eq!(app.asked(), [(Way::Frontmost, 500)]);
        let never = App::default();
        assert!(!settle(&never, &|| false, &never.clock));
        assert_eq!((never.asked().len(), never.ms()), (1, 1100));
    }

    #[test]
    fn an_opened_app_that_came_by_itself_is_not_asked_for() {
        let app = App {
            due: RefCell::new(Some(MS * 90)),
            ..App::default()
        };
        assert!(settle(&app, &|| false, &app.clock));
        assert!(app.asked().is_empty());
        assert!(app.ms() < 110, "{} ms", app.ms());
    }

    #[test]
    fn an_opened_app_is_left_behind_when_the_person_went_elsewhere() {
        let app = App::that_comes(Way::Frontmost, 0);
        assert!(!settle(&app, &|| true, &app.clock));
        assert!(app.asked().is_empty(), "it takes nobody's keys");
    }
}
