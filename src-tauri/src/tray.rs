// The tray icon, and with it the app's right to outlive its window (docs/36).
//
// A desktop machine keeps syncing and keeps the memory passes going while its
// owner reads on a phone. That needs the process to survive the window being closed,
// which is what this module is: an icon with a menu, a close button that hides
// instead of quitting, and one honest way out.
//
// Desktop only. The module is compiled out on iOS and Android, where there is no
// tray and the window is the app.
//
// Linux notes, all measured against the tray-icon crate this rides on:
//
// - Mouse events on the icon are never emitted. The click handler below is for
//   macOS and Windows; on Linux the context menu is the entire interface, so
//   everything the icon can do is also a menu item.
// - The tooltip is unsupported.
// - The icon needs a StatusNotifier host on the desktop to appear at all
//   (libayatana-appindicator3 at runtime, plus a shell that shows it — GNOME
//   needs an extension). Nothing here can detect a missing host: the icon is
//   registered over D-Bus and simply goes nowhere. See the README.

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Runtime,
};

pub const TRAY_ID: &str = "main";
const SHOW_ITEM: &str = "show";
const QUIT_ITEM: &str = "quit";

// Build the icon. Returns whether it was built: the caller only takes the window
// hostage (hide-on-close) when there is something left to reach the app by.
pub fn init<R: Runtime>(app: &AppHandle<R>) -> bool {
    match build(app) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("failed to create the tray icon: {err}");
            false
        }
    }
}

fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, SHOW_ITEM, "Show Reading Partner", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT_ITEM, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Reading Partner")
        // The left click toggles the window; the menu is the right click. Only
        // macOS and Windows ever see this — Linux shows the menu on either.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            SHOW_ITEM => show_window(app),
            QUIT_ITEM => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

// Bring the window back, whatever it was hiding behind. Hidden and minimised are
// separate states and a window can be in both, so both are undone.
fn show_window<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

// The click on the icon: away if it is in front, back otherwise. A minimised
// window still reports itself visible, so it counts as away.
fn toggle_window<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let up = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);
    if up {
        let _ = window.hide();
    } else {
        show_window(app);
    }
}

// Closing the window puts the app in the tray instead of ending it. Installed
// only when the icon was built, so a desktop with no tray at all cannot end up
// with an app it can neither see nor quit.
pub fn hide_on_close<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = handle.hide();
        }
    });
}
