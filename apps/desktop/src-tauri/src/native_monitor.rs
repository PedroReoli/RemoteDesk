use crate::native_lease::{Binding, HumanGrant, MonitorStamp};
pub fn exact_monitor(id: u32) -> Result<(xcap::Monitor, MonitorStamp), String> {
    for monitor in xcap::Monitor::all().map_err(|_| "Não foi possível enumerar monitores.")? {
        if monitor
            .id()
            .map_err(|_| "Monitor sem identidade estável.")?
            != id
        {
            continue;
        }
        let stamp = MonitorStamp {
            id,
            name: monitor.name().map_err(|_| "Monitor sem nome.")?,
            x: monitor.x().map_err(|_| "Geometria inválida.")?,
            y: monitor.y().map_err(|_| "Geometria inválida.")?,
            width: monitor.width().map_err(|_| "Dimensão inválida.")?,
            height: monitor.height().map_err(|_| "Dimensão inválida.")?,
        };
        if stamp.width == 0
            || stamp.height == 0
            || u64::from(stamp.width) * u64::from(stamp.height) > 33_554_432
        {
            return Err("Monitor excede o orçamento de captura.".into());
        }
        return Ok((monitor, stamp));
    }
    Err("Monitor consentido não encontrado; nenhum fallback foi usado.".into())
}
#[cfg(windows)]
pub fn confirm(binding: Binding, id: u32) -> Result<HumanGrant, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SYSTEMMODAL, MB_YESNO,
    };
    let (_, stamp) = exact_monitor(id)?;
    let action = if binding.scope == "CONTROL" {
        "ver este monitor e CONTROLAR mouse e teclado"
    } else {
        "somente VER este monitor"
    };
    let text=format!("Autorizar agora o operador a {action}?\n\nAPI: {}\nPedido: {}\nOperador: {}\nDispositivo: {}\nFingerprint remoto conferido:\n{}\n\nMonitor: {} (ID {}, {}×{}, origem {},{})\n\nTeclado exige janela em foco contida neste monitor. Fechar o canal ou revogar no host bloqueia novas operações e encerra a conexão. Permissão só vale nesta conexão; falha de rede encerra a operação. Não compartilhe se estes dados não conferirem.",binding.origin,binding.request_id,binding.operator_id,binding.device_id,binding.peer_fingerprint,stamp.name,stamp.id,stamp.width,stamp.height,stamp.x,stamp.y);
    let text: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
    let title: Vec<u16> = "RemoteDesk: autorizar tela e entrada neste monitor"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    if unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SYSTEMMODAL,
        )
    } != IDYES
    {
        return Err("Compartilhamento recusado no host.".into());
    }
    if exact_monitor(id)?.1 != stamp {
        return Err("Monitor mudou durante o consentimento.".into());
    }
    Ok(HumanGrant::from_dialog(binding, stamp))
}
#[cfg(not(windows))]
pub fn confirm(_: Binding, _: u32) -> Result<HumanGrant, String> {
    Err("Consentimento IO exige Windows.".into())
}
