use crate::{agent_identity, operator_store::Store};
use ed25519_dalek::SigningKey;
use std::path::Path;

pub fn operator_key(root: &Path, origin: &str, user: &str) -> Result<SigningKey, String> {
    let store = Store::open(root, origin, user)?;
    let j = store.load()?;
    if j.status != "REGISTERED" {
        return Err("Chave do operador não confirmada ou bloqueada localmente.".into());
    }
    Ok(SigningKey::from_bytes(
        j.active.as_ref().ok_or("Chave do operador ausente.")?,
    ))
}
pub fn operator_current(root: &Path, origin: &str, user: &str, public: &str) -> bool {
    operator_key(root, origin, user)
        .and_then(|key| agent_identity::public_key(&key))
        .is_ok_and(|p| p == public)
}
#[cfg(windows)]
pub fn confirm(
    origin: &str,
    request: &str,
    operator: &str,
    device: &str,
    peer: &str,
) -> Result<(), String> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    use sha2::{Digest, Sha256};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SYSTEMMODAL, MB_YESNO,
    };
    crate::mutual_handshake::trusted_peer(peer)?;
    let der = URL_SAFE_NO_PAD
        .decode(peer)
        .map_err(|_| "Chave remota inválida.")?;
    let fingerprint = format!("{:x}", Sha256::digest(der));
    let message=format!("Compare o fingerprint REMOTO por canal autenticado independente do relay. Não prossiga com chave recebida somente pelo relay.\n\nAPI: {origin}\nPedido: {request}\nOperador: {operator}\nDispositivo: {device}\n\nSHA-256 da identidade remota:\n{fingerprint}\n\nConferiu com a outra ponta? Apenas autenticação experimental; mídia e controle continuam bloqueados.");
    let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
    let title: Vec<u16> = "RemoteDesk: conferir identidade remota"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let answer = unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SYSTEMMODAL,
        )
    };
    if answer != IDYES {
        return Err("Handshake cancelado localmente.".into());
    }
    Ok(())
}
#[cfg(not(windows))]
pub fn confirm(_: &str, _: &str, _: &str, _: &str, _: &str) -> Result<(), String> {
    Err("Confirmação exige Windows.".into())
}
