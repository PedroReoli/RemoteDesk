use serde::Deserialize;
use std::ptr::null;
use windows_sys::Win32::{
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Shell::{SetCurrentProcessExplicitAppUserModelID, ShellExecuteW},
        WindowsAndMessaging::{
            LoadImageW, SendMessageW, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTSIZE, LR_SHARED,
            SW_SHOWNORMAL, WM_SETICON,
        },
    },
};

pub(crate) fn identify_process() {
    // Match the AppUserModelID that the Tauri NSIS installer writes to its shortcuts.
    let id: Vec<u16> = "com.domus.remotedesk".encode_utf16().chain([0]).collect();
    unsafe {
        SetCurrentProcessExplicitAppUserModelID(id.as_ptr());
    }
}

pub(crate) fn apply_window_icon(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let hwnd = window.hwnd()?.0;
    // Tauri embeds this group in the executable. A shared resource handle stays
    // valid for the process lifetime, including taskbar redraws.
    let resource = tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID as usize as *const u16;
    let module = unsafe { GetModuleHandleW(null()) };
    if !module.is_null() {
        let icon = unsafe {
            LoadImageW(
                module,
                resource,
                IMAGE_ICON,
                0,
                0,
                LR_DEFAULTSIZE | LR_SHARED,
            )
        };
        if !icon.is_null() {
            unsafe {
                SendMessageW(hwnd, WM_SETICON, ICON_BIG as usize, icon as isize);
                SendMessageW(hwnd, WM_SETICON, ICON_SMALL as usize, icon as isize);
            }
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TunnelPage {
    ChatGpt,
    Platform,
}

#[tauri::command]
pub fn open_tunnel_page(page: TunnelPage) -> Result<(), &'static str> {
    let url = match page {
        TunnelPage::ChatGpt => "https://chatgpt.com/plugins",
        TunnelPage::Platform => "https://platform.openai.com/settings/organization/tunnels",
    };
    let url: Vec<u16> = url.encode_utf16().chain([0]).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            null(),
            url.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("Não foi possível abrir o navegador padrão.");
    }
    Ok(())
}
