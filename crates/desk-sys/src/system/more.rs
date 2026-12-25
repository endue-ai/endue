//! What ED-05 adds to the system (ADR 0471): the radios, and the panes of the system's settings
//! where the person does what the system lets no app do (join a network, pair a device) or what it
//! offers no supported way to do.

use crate::{Error, ErrorCode};

/// Wi-Fi's power, and the network it is on when the system says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wifi {
    pub on: bool,
    /// Absent when on none, or when the system hides the name.
    pub network: Option<String>,
}

/// A paired Bluetooth device.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BluetoothDevice {
    pub name: String,
    pub connected: bool,
}

/// Bluetooth's power and the paired devices.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bluetooth {
    pub on: bool,
    pub devices: Vec<BluetoothDevice>,
}

/// A pane of the system's settings. Sound, Keyboard and Battery are ED-30's (ADR 0660): the
/// output device and the input source where the system has no way, the keyboard's backlight, and
/// Low Power Mode; Night Shift and True Tone are in Displays.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pane {
    Wifi,
    Bluetooth,
    Displays,
    Focus,
    Sound,
    Keyboard,
    Battery,
    /// Where the person allows or forbids one permission (ADR 0643).
    Privacy(Privacy),
}

/// A permission an assistant feature needs, by its page of the system's settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Privacy {
    Microphone,
    Speech,
    Accessibility,
    ScreenRecording,
    Camera,
    Calendar,
    Reminders,
    Contacts,
    Automation,
    Notifications,
}

impl Privacy {
    /// Every one, in the order the desk lists them.
    pub const ALL: [Privacy; 10] = [
        Privacy::Microphone,
        Privacy::Speech,
        Privacy::Accessibility,
        Privacy::ScreenRecording,
        Privacy::Camera,
        Privacy::Calendar,
        Privacy::Reminders,
        Privacy::Contacts,
        Privacy::Automation,
        Privacy::Notifications,
    ];
}

/// The macOS settings pane of `privacy`, as `x-apple.systempreferences:` names it.
pub fn mac_privacy(privacy: Privacy) -> &'static str {
    match privacy {
        Privacy::Microphone => "com.apple.preference.security?Privacy_Microphone",
        Privacy::Speech => "com.apple.preference.security?Privacy_SpeechRecognition",
        Privacy::Accessibility => "com.apple.preference.security?Privacy_Accessibility",
        Privacy::ScreenRecording => "com.apple.preference.security?Privacy_ScreenCapture",
        Privacy::Camera => "com.apple.preference.security?Privacy_Camera",
        Privacy::Calendar => "com.apple.preference.security?Privacy_Calendars",
        Privacy::Reminders => "com.apple.preference.security?Privacy_Reminders",
        Privacy::Contacts => "com.apple.preference.security?Privacy_Contacts",
        Privacy::Automation => "com.apple.preference.security?Privacy_Automation",
        Privacy::Notifications => "com.apple.Notifications-Settings.extension",
    }
}

/// The Windows settings page of `privacy`, where Windows has one.
pub fn windows_privacy(privacy: Privacy) -> Option<&'static str> {
    match privacy {
        Privacy::Microphone => Some("ms-settings:privacy-microphone"),
        Privacy::Speech => Some("ms-settings:privacy-speech"),
        Privacy::Camera => Some("ms-settings:privacy-webcam"),
        Privacy::Calendar => Some("ms-settings:privacy-calendar"),
        Privacy::Contacts => Some("ms-settings:privacy-contacts"),
        Privacy::Notifications => Some("ms-settings:notifications"),
        Privacy::Accessibility
        | Privacy::ScreenRecording
        | Privacy::Reminders
        | Privacy::Automation => None,
    }
}

/// `unsupported`: the system offers no supported way to do `what`; its pane is the way.
pub fn no_way<T>(what: &str) -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        format!("{what} has no supported way on this computer; its settings pane does it"),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_privacy_page_has_its_address() {
        for privacy in Privacy::ALL {
            assert!(
                mac_privacy(privacy).starts_with("com.apple."),
                "{privacy:?}"
            );
            if let Some(page) = windows_privacy(privacy) {
                assert!(page.starts_with("ms-settings:"), "{privacy:?}");
            }
        }
        assert_eq!(
            mac_privacy(Privacy::Microphone),
            "com.apple.preference.security?Privacy_Microphone"
        );
        assert_eq!(
            mac_privacy(Privacy::ScreenRecording),
            "com.apple.preference.security?Privacy_ScreenCapture"
        );
        assert_eq!(
            windows_privacy(Privacy::Camera),
            Some("ms-settings:privacy-webcam")
        );
        // Windows has no page for these: the desk answers that nothing opened.
        assert_eq!(windows_privacy(Privacy::Accessibility), None);
        assert_eq!(windows_privacy(Privacy::Automation), None);
    }
}
