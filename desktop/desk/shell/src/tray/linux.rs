//! The tray on Linux (ADR 0494). `tray-icon` shows it through libappindicator, which needs GTK and
//! its main loop on the thread that made the icon; the shell runs winit's loop instead. So the
//! tray gets a thread of its own, `desk-tray`: it initializes GTK, builds the icon and its menu,
//! and runs GTK's main loop for the life of the desk; the icon never leaves it. A new language or
//! a staged build reaches it through glib's main context, and a click comes back through the same
//! menu handler as on macOS and Windows (`menu::listen`).
//!
//! GTK is initialized once per process, and this thread then owns its default main context. rfd's
//! file dialogs post their work to that same context, so they run on this thread too: every GTK
//! call stays on one thread. The desk shows its icon in panels that host StatusNotifierItems
//! (KDE, most panels; GNOME with the AppIndicator extension).

use std::cell::RefCell;
use std::sync::mpsc;
use std::thread;

use gtk::glib::MainContext;
use tray_icon::TrayIcon;

use crate::words::Language;

thread_local! {
    /// The icon, on the tray's thread only.
    static ICON: RefCell<Option<TrayIcon>> = const { RefCell::new(None) };
}

/// The tray's thread, reached through its main context.
pub struct Tray {
    context: MainContext,
}

impl Tray {
    /// Start the tray's thread and wait until its icon is built, or why it is not.
    pub fn start(language: Language, staged: Option<&str>) -> Result<Tray, String> {
        let staged = staged.map(str::to_owned);
        let (told, built) = mpsc::channel::<Result<MainContext, String>>();
        thread::Builder::new()
            .name("desk-tray".to_owned())
            .spawn(move || {
                if let Err(why) = gtk::init() {
                    let _ = told.send(Err(format!("GTK did not start ({why})")));
                    return;
                }
                match super::build(language, staged.as_deref()) {
                    Ok(icon) => {
                        ICON.with(|kept| *kept.borrow_mut() = Some(icon));
                        let _ = told.send(Ok(MainContext::default()));
                        gtk::main();
                    }
                    Err(why) => {
                        let _ = told.send(Err(why));
                    }
                }
            })
            .map_err(|why| format!("no tray thread ({why})"))?;
        let context = built
            .recv()
            .map_err(|_| "the tray's thread ended".to_owned())??;
        Ok(Tray { context })
    }

    /// Set the menu in `language` that offers `staged`, on the tray's thread.
    pub fn offer(&self, language: Language, staged: Option<&str>) {
        let staged = staged.map(str::to_owned);
        self.context.invoke(move || {
            ICON.with(|kept| {
                if let Some(icon) = kept.borrow().as_ref() {
                    super::reword(icon, language, staged.as_deref());
                }
            });
        });
    }
}
