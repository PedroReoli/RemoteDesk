use serde::{Deserialize, Serialize};

/// Informações de exibição de um monitor físico.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DisplayInfo {
    pub id: u32,
    pub name: String,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub x: i32,
    #[serde(default)]
    pub y: i32,
    pub is_primary: bool,
    pub scale_factor: f64,
}

/// Encontra e lista todos os monitores conectados ao sistema.
pub fn list_all_monitors() -> Result<Vec<DisplayInfo>, String> {
    let monitors =
        xcap::Monitor::all().map_err(|e| format!("Falha ao enumerar monitores: {}", e))?;

    let mut result = Vec::with_capacity(monitors.len());
    for (index, monitor) in monitors.iter().enumerate() {
        let id = monitor.id().unwrap_or(index as u32);
        let name = monitor
            .name()
            .unwrap_or_else(|_| format!("Display {}", index + 1));
        let width = monitor.width().unwrap_or(0);
        let height = monitor.height().unwrap_or(0);
        let x = monitor.x().unwrap_or(0);
        let y = monitor.y().unwrap_or(0);
        let is_primary = monitor.is_primary().unwrap_or(false);
        let scale_factor = monitor.scale_factor().unwrap_or(1.0) as f64;

        result.push(DisplayInfo {
            id,
            name,
            width,
            height,
            x,
            y,
            is_primary,
            scale_factor,
        });
    }

    Ok(result)
}

/// Obtém as coordenadas e dimensões absolutas do monitor para mapeamento de cursor.
pub fn get_monitor_geometry(display_id: u32) -> Result<(i32, i32, u32, u32), String> {
    let monitors =
        xcap::Monitor::all().map_err(|e| format!("Falha ao acessar monitores: {}", e))?;

    for (index, monitor) in monitors.iter().enumerate() {
        let id = monitor.id().unwrap_or(index as u32);
        if id == display_id {
            let x = monitor.x().unwrap_or(0);
            let y = monitor.y().unwrap_or(0);
            let width = monitor.width().unwrap_or(1920);
            let height = monitor.height().unwrap_or(1080);
            return Ok((x, y, width, height));
        }
    }

    // Se não encontrou pelo ID exato, tenta o monitor primário ou o primeiro disponível
    if let Some(first) = monitors.first() {
        let x = first.x().unwrap_or(0);
        let y = first.y().unwrap_or(0);
        let width = first.width().unwrap_or(1920);
        let height = first.height().unwrap_or(1080);
        return Ok((x, y, width, height));
    }

    Err(format!(
        "Monitor com display_id {} não encontrado",
        display_id
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_display_info_serialization() {
        let info = DisplayInfo {
            id: 1,
            name: "Primary Monitor".into(),
            width: 1920,
            height: 1080,
            x: 0,
            y: 0,
            is_primary: true,
            scale_factor: 1.0,
        };

        let json = serde_json::to_string(&info).expect("serialize DisplayInfo");
        assert!(json.contains("\"id\":1"));
        assert!(json.contains("\"width\":1920"));
        assert!(json.contains("\"is_primary\":true"));

        let deserialized: DisplayInfo =
            serde_json::from_str(&json).expect("deserialize DisplayInfo");
        assert_eq!(deserialized, info);
    }

    #[test]
    fn test_list_all_monitors_runs_without_panic() {
        // Verifica que list_all_monitors não entra em pânico no ambiente atual
        let result = list_all_monitors();
        assert!(result.is_ok());
        let list = result.unwrap();
        // Se houver monitores conectados, valida campos básicos
        for m in list {
            assert!(m.width > 0);
            assert!(m.height > 0);
            assert!(m.scale_factor > 0.0);
        }
    }
}
