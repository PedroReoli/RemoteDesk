use crate::{
    mcp_agent_session::{
        build_agent_lease, confirm_windows_dialog, AgentSessionManager, SCREENSHOT_MIN_INTERVAL,
    },
    native_device::{Device, NativeDevice},
    native_monitor::exact_monitor,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const MAX_IMAGE_EDGE: u32 = 1280;
const JPEG_QUALITY: u8 = 75;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectMonitorArgs {
    pub monitor_id: u32,
}

pub fn list_monitors(manager: &AgentSessionManager) -> Result<Value, String> {
    let (approved, selected_id) = manager.with_session(|s| {
        if !s.permissions.screen_view {
            return Err("Permissão de visualização de tela não concedida.".to_owned());
        }
        Ok((
            s.approved_monitors.clone(),
            s.selected_monitor.as_ref().map(|m| m.id),
        ))
    })?;

    let monitors = xcap::Monitor::all().map_err(|_| "Não foi possível enumerar monitores.")?;
    let mut items = Vec::new();
    for m in monitors {
        let Ok(id) = m.id() else { continue };
        let name = m.name().unwrap_or_else(|_| format!("Monitor {id}"));
        let x = m.x().unwrap_or(0);
        let y = m.y().unwrap_or(0);
        let width = m.width().unwrap_or(0);
        let height = m.height().unwrap_or(0);
        let scale_factor = m.scale_factor().unwrap_or(1.0);
        let is_primary = m.is_primary().unwrap_or(false);
        items.push(json!({
            "id": id,
            "name": name,
            "x": x,
            "y": y,
            "width": width,
            "height": height,
            "scaleFactor": scale_factor,
            "isPrimary": is_primary,
            "authorized": approved.contains(&id),
            "selected": selected_id == Some(id)
        }));
    }
    Ok(json!({ "monitors": items }))
}

pub async fn select_monitor(
    manager: &AgentSessionManager,
    args: SelectMonitorArgs,
) -> Result<Value, String> {
    let (already_approved, client_label, generation, input_allowed) = manager.with_session(|s| {
        if !s.permissions.screen_view {
            return Err("Permissão de visualização de tela não concedida.".to_owned());
        }
        Ok((
            s.approved_monitors.contains(&args.monitor_id),
            s.client.display_label(),
            s.generation,
            s.permissions.input_control,
        ))
    })?;

    let (_, stamp) = exact_monitor(args.monitor_id)?;

    if !already_approved {
        let title = "RemoteDesk: autorizar outro monitor para o agente";
        let access = if input_allowed { "visualização e controle" } else { "visualização" };
        let body = format!(
            "O cliente MCP ({client_label}) solicitou {access} em outro monitor:\n\nMonitor: {} (ID {})\nDimensões: {}×{} (origem {},{})\n\nAutorizar este monitor na sessão atual?",
            stamp.name, stamp.id, stamp.width, stamp.height, stamp.x, stamp.y
        );
        let confirmed = tokio::task::spawn_blocking(move || confirm_windows_dialog(title, &body))
            .await
            .map_err(|_| "Falha ao exibir confirmação no Windows.".to_owned())?;
        if !confirmed {
            return Err("Troca para outro monitor recusada pelo usuário no Windows.".to_owned());
        }
        if exact_monitor(args.monitor_id)?.1 != stamp {
            return Err("Geometria do monitor mudou durante a confirmação.".to_owned());
        }
    }

    manager.with_session(|s| {
        if s.generation != generation || !s.permissions.screen_view || s.permissions.input_control != input_allowed
            || (already_approved && !s.approved_monitors.contains(&stamp.id))
        {
            return Err("A autorização mudou durante a troca. Tente novamente.".into());
        }
        if !s.approved_monitors.contains(&stamp.id) {
            s.approved_monitors.push(stamp.id);
        }
        s.selected_monitor = Some(stamp.clone());
        s.generation += 1;
        s.release_device();
        let lease = build_agent_lease(
            &s.session_id,
            s.generation,
            &s.client,
            s.expires,
            stamp.clone(),
            s.permissions.input_control && !s.control_paused,
        )?;
        s.lease = Some(lease);
        Ok(json!({
            "selectedMonitor": stamp,
            "authorized": true
        }))
    })
}

pub fn capture_screenshot(manager: &AgentSessionManager) -> Result<Value, String> {
    let (rgba, stamp) = manager.with_session(|s| {
        if !s.permissions.screen_view {
            return Err("Permissão de visualização de tela não concedida.".to_owned());
        }
        if let Some(last) = s.last_screenshot_at {
            if last.elapsed() < SCREENSHOT_MIN_INTERVAL {
                return Err(
                    "Limite de taxa de captura atingido (aguarde 500ms entre capturas)."
                        .to_owned(),
                );
            }
        }
        let stamp = s
            .selected_monitor
            .clone()
            .ok_or_else(|| "Nenhum monitor autorizado selecionado.".to_owned())?;
        if exact_monitor(stamp.id)?.1 != stamp {
            s.release_device();
            return Err("Monitor alterado ou desconectado; captura bloqueada.".to_owned());
        }
        let lease = s
            .lease
            .clone()
            .ok_or_else(|| "Lease nativa de captura indisponível.".to_owned())?;
        if s.device.is_none() {
            s.device = Some(NativeDevice::open(
                stamp.clone(),
                s.permissions.input_control && !s.control_paused,
            )?);
        }
        lease.refresh_guard(true);
        lease.fresh_pong();
        let dev = s.device.as_mut().unwrap();
        let image = lease.with_io(false, |permit| dev.capture(permit))?;
        s.last_screenshot_at = Some(Instant::now());
        Ok((image, stamp))
    })?;

    let (img_w, img_h, jpeg_bytes) = encode_bounded_jpeg(rgba)?;
    let frame_id = manager.with_session(|s| Ok(s.record_frame(stamp.clone(), img_w, img_h)))?;
    let captured_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let b64 = STANDARD.encode(jpeg_bytes);
    let meta = json!({
        "frameId": frame_id,
        "monitorId": stamp.id,
        "monitorName": stamp.name,
        "monitorX": stamp.x,
        "monitorY": stamp.y,
        "monitorWidth": stamp.width,
        "monitorHeight": stamp.height,
        "imageWidth": img_w,
        "imageHeight": img_h,
        "capturedAtMs": captured_at_ms
    });

    Ok(json!({
        "content": [
            { "type": "image", "data": b64, "mimeType": "image/jpeg" },
            { "type": "text", "text": meta.to_string() }
        ]
    }))
}

fn encode_bounded_jpeg(rgba: image::RgbaImage) -> Result<(u32, u32, Vec<u8>), String> {
    let dyn_img = DynamicImage::ImageRgba8(rgba);
    let (w, h) = (dyn_img.width(), dyn_img.height());
    let scaled = if w > MAX_IMAGE_EDGE || h > MAX_IMAGE_EDGE {
        let ratio = (MAX_IMAGE_EDGE as f64 / w.max(h) as f64).min(1.0);
        let nw = ((w as f64) * ratio).round().max(1.0) as u32;
        let nh = ((h as f64) * ratio).round().max(1.0) as u32;
        dyn_img.resize_exact(nw, nh, FilterType::Triangle)
    } else {
        dyn_img
    };
    let out_w = scaled.width();
    let out_h = scaled.height();
    let rgb = scaled.to_rgb8();
    let mut buf = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut buf, JPEG_QUALITY);
    encoder
        .encode_image(&rgb)
        .map_err(|_| "Falha ao codificar captura em JPEG.".to_owned())?;
    Ok((out_w, out_h, buf))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode_bounded_jpeg_scales_and_returns_bytes() {
        let img = image::RgbaImage::new(2560, 1440);
        let (w, h, bytes) = encode_bounded_jpeg(img).unwrap();
        assert_eq!(w, 1280);
        assert_eq!(h, 720);
        assert!(bytes.starts_with(&[0xFF, 0xD8]));
    }
}
