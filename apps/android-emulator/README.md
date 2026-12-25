# Android Emulator

Open **Android Emulator** from the Desk launcher. Choose a running emulator and select **Connect**,
or choose an Android Virtual Device (AVD) and select **Start device** to boot it without a separate
window. Create AVDs in Android Studio's Device Manager. The SDK needs Android Emulator and Platform-Tools.
Select **Refresh devices** to discover them when you want to connect.

The app finds `adb` and `emulator` on PATH and in the standard Android Studio SDK locations on
macOS, Linux and Windows. For another installation, enter its absolute path under **SDK directory**.

- Tap, hold or drag on the live screen. Focus it to send printable ASCII and navigation keys.
  Android's on-screen keyboard handles other scripts. The navigation bar provides Back, Home,
  Recent apps, Rotate and Pause preview.
- **Conditions** applies battery level, charger state, mobile bandwidth and latency, GPS coordinates,
  night mode and font scale. Choose a supplied preset or save your own. Empty fields keep their
  current values. A failed step reports which preceding changes were applied.
- **Apps** installs a chosen APK and lists user-installed packages. Launch an app with activity timing,
  inspect its memory usage, or read its rendered frame count, jank and frame-time percentiles.
- **Device** saves a full-resolution PNG, manages named snapshots and powers
  off the selected emulator. Restore and overwrite both ask before replacing device state.
- **Logcat** reads up to 300 recent entries at the selected minimum priority and filters them by text.

`endue.android-emulator` uses the public app SDK and `proc.spawn`. Device calls target one
`emulator-<port>` serial on the loopback ADB server. The preview requests one PNG at a time, at most
once a second while the screen stays the same, and pauses when hidden. Disconnect releases the
preview and input. An externally started emulator keeps running. Desk owns the process it launches
and ends it when the app unloads.
The open and save dialogs grant access to the selected paths. Presets stay in the app's store.
Agents use `state` for the visible device, cached choices and exact session ID, `pause-preview` or
`disconnect` for local controls, and `operate` for one reviewed action on the connected emulator.
The existing SDK grant must still cover the action (ADR 0394).
The underlying commands are documented in the [ADB guide](https://developer.android.com/tools/adb)
and the [emulator console reference](https://developer.android.com/studio/run/emulator-console).

```sh
pnpm exec vitest run apps/android-emulator
just test-e2e android-emulator.spec.ts
cargo run -p desk-cli -- app validate apps/android-emulator
```
