use crate::agent_identity::{fingerprint, load_key};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalIdentity {
    pub origin: String,
    pub device_id: String,
    pub fingerprint: String,
    pub public_key: String,
}

pub fn prepare(root: &Path, origin: &str, device: &str) -> Result<LocalIdentity, String> {
    let key = load_key(root, origin, true)?;
    Ok(LocalIdentity {
        origin: origin.into(),
        device_id: device.into(),
        fingerprint: fingerprint(&key)?,
        public_key: crate::agent_identity::public_key(&key)?,
    })
}

pub fn check_fingerprint(root: &Path, origin: &str, expected: &str) -> Result<String, String> {
    let actual = fingerprint(&load_key(root, origin, false)?)?;
    if expected.len() != 64 || expected != actual {
        return Err("Fingerprint não confere com a identidade local. Prepare e confira a identidade novamente.".into());
    }
    Ok(actual)
}

#[cfg(windows)]
pub fn confirm(
    origin: &str,
    device: &str,
    invitation: &str,
    fingerprint: &str,
) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SYSTEMMODAL, MB_YESNO,
    };
    let message = format!("Confirme com o administrador por um canal autenticado antes de continuar.\n\nAPI: {origin}\nDispositivo: {device}\nConvite: {invitation}\n\nFingerprint SHA-256 da chave pública SPKI DER deste computador:\n{fingerprint}\n\nEstes dados conferem? Esta confirmação não libera sessão, captura ou controle remoto.");
    let message: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
    let title: Vec<u16> = "RemoteDesk: confirmar identidade local"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let answer = unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SYSTEMMODAL,
        )
    };
    if answer != IDYES {
        return Err("Pareamento cancelado localmente; convite não enviado.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn confirm(_: &str, _: &str, _: &str, _: &str) -> Result<(), String> {
    Err("Confirmação local disponível somente no Windows.".into())
}
