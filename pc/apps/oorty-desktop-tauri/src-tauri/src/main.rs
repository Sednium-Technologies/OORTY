#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        // Enforce XDG Desktop Portal on Linux desktop environments (e.g. KDE Plasma / Dolphin)
        // so that file dialogs and webview choosers use the system default native file selector.
        if std::env::var_os("GTK_USE_PORTAL").is_none() {
            std::env::set_var("GTK_USE_PORTAL", "1");
        }

        // Enforce hardware acceleration policy on WebKitGTK unless explicitly overridden
        if std::env::var_os("WEBKIT_HARDWARE_ACCELERATION_POLICY").is_none() {
            std::env::set_var("WEBKIT_HARDWARE_ACCELERATION_POLICY", "always");
        }

        // Ensure compositing mode is not inadvertently disabled to software rendering
        if std::env::var("WEBKIT_DISABLE_COMPOSITING_MODE").as_deref() == Ok("1") {
            std::env::remove_var("WEBKIT_DISABLE_COMPOSITING_MODE");
        }
    }

    oorty_desktop_tauri_lib::run();
}
