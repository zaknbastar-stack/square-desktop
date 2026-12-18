//! Global Windows media-key listener.
//!
//! Installs a low-level keyboard hook on a dedicated message-loop thread and
//! forwards the media keys to the frontend as a `media-key` event. Other keys
//! and media-key releases pass through untouched.

#[cfg(target_os = "windows")]
mod imp {
    use std::sync::OnceLock;

    use tauri::{AppHandle, Emitter};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_MEDIA_STOP,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, GetMessageW, SetWindowsHookExW, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL,
        WM_KEYDOWN, WM_SYSKEYDOWN,
    };

    static APP: OnceLock<AppHandle> = OnceLock::new();

    unsafe extern "system" fn keyboard_hook(
        code: i32,
        wparam: windows_sys::Win32::Foundation::WPARAM,
        lparam: windows_sys::Win32::Foundation::LPARAM,
    ) -> windows_sys::Win32::Foundation::LRESULT {
        if code >= 0
            && (wparam == WM_KEYDOWN as usize || wparam == WM_SYSKEYDOWN as usize)
            && lparam != 0
        {
            let info = &*(lparam as *const KBDLLHOOKSTRUCT);
            let key = info.vkCode as u16;
            let action = match key {
                VK_MEDIA_PLAY_PAUSE => Some("playpause"),
                VK_MEDIA_NEXT_TRACK => Some("next"),
                VK_MEDIA_PREV_TRACK => Some("previous"),
                VK_MEDIA_STOP => Some("stop"),
                _ => None,
            };
            if let Some(action) = action {
                if let Some(app) = APP.get() {
                    let _ = app.emit("media-key", action);
                }
                // Consume the key while Square Desktop is running so the
                // system and other players do not also react to it.
                return 1;
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    pub fn spawn(app: AppHandle) {
        let _ = APP.set(app);
        let spawned = std::thread::Builder::new()
            .name("square-media-keys".to_string())
            .spawn(|| unsafe {
                let hook =
                    SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), std::ptr::null_mut(), 0);
                if hook.is_null() {
                    return;
                }
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {}
                // GetMessageW only returns 0 for WM_QUIT; -1 means an error.
            });
        if spawned.is_err() {
            eprintln!("Square Desktop: could not start the media-key listener thread.");
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    pub fn spawn(_app: tauri::AppHandle) {}
}

pub use imp::spawn as spawn_media_key_listener;
