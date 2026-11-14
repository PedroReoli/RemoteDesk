use crate::capture::encoder::FrameEncoder;
use crate::ipc::events::{FramePayload, StreamStatusPayload};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Configuração do pipeline de captura.
#[derive(Clone, Debug)]
pub struct CaptureConfig {
    pub display_id: u32,
    pub fps: u32,
    pub quality: u8,
}

impl Default for CaptureConfig {
    fn default() -> Self {
        Self {
            display_id: 0,
            fps: 30,
            quality: 75,
        }
    }
}

/// Gerenciador de ciclo de vida do motor de captura.
pub struct CaptureManager {
    is_running: Arc<AtomicBool>,
}

impl CaptureManager {
    pub fn new() -> Self {
        Self {
            is_running: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Verifica se o pipeline de captura está ativo.
    pub fn is_running(&self) -> bool {
        self.is_running.load(Ordering::SeqCst)
    }

    /// Inicia o loop de captura em thread dedicada com pacing de FPS e reconexão DXGI resiliente.
    pub fn start(&self, config: CaptureConfig, app: AppHandle) -> Result<(), String> {
        crate::session_pipeline::require_available()?;
        if self.is_running.load(Ordering::SeqCst) {
            // Se já estava em execução, interrompe a anterior antes de reiniciar
            self.stop()?;
            thread::sleep(Duration::from_millis(100));
        }

        self.is_running.store(true, Ordering::SeqCst);
        let running_flag = self.is_running.clone();

        thread::Builder::new()
            .name("domus-capture-engine".into())
            .spawn(move || {
                run_capture_loop(config, running_flag, app);
            })
            .map_err(|e| format!("Falha ao iniciar thread de captura: {}", e))?;

        Ok(())
    }

    /// Interrompe graciosamente o loop de captura.
    pub fn stop(&self) -> Result<(), String> {
        self.is_running.store(false, Ordering::SeqCst);
        Ok(())
    }
}

impl Default for CaptureManager {
    fn default() -> Self {
        Self::new()
    }
}

/// Loop principal de captura, compressão e despacho de eventos Tauri.
fn run_capture_loop(config: CaptureConfig, running: Arc<AtomicBool>, app: AppHandle) {
    let mut encoder = FrameEncoder::new(config.quality);
    let fps_clamped = config.fps.clamp(1, 60);
    let frame_interval = Duration::from_millis(1000 / fps_clamped as u64);

    let _ = app.emit(
        "stream:status",
        StreamStatusPayload {
            state: "connected".into(),
            message: Some(format!("Captura iniciada no display {}", config.display_id)),
        },
    );

    while running.load(Ordering::Relaxed) {
        let frame_start = Instant::now();

        // Localiza o monitor selecionado
        let monitor = match find_xcap_monitor(config.display_id) {
            Ok(m) => m,
            Err(e) => {
                let _ = app.emit(
                    "stream:status",
                    StreamStatusPayload {
                        state: "reconnecting".into(),
                        message: Some(format!("Monitor indisponível, tentando reconectar: {}", e)),
                    },
                );
                thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        // Captura o frame via xcap
        match monitor.capture_image() {
            Ok(image) => {
                let width = image.width();
                let height = image.height();

                match encoder.encode_to_base64(width, height, image.as_raw()) {
                    Ok(b64_data) => {
                        let timestamp = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis() as u64;

                        let payload = FramePayload {
                            display_id: config.display_id,
                            width,
                            height,
                            format: "jpeg".into(),
                            data: b64_data,
                            timestamp,
                        };

                        // Despacho de frame via Tauri Event (Lossy Backpressure: não bloqueia em caso de cliente lento)
                        let _ = app.emit("stream:frame", payload);
                    }
                    Err(e) => {
                        eprintln!("[Capture Engine] Erro na compressão do frame: {}", e);
                    }
                }
            }
            Err(e) => {
                // Recuperação resiliente de perda de superfície DXGI (lock de tela, UAC, transição de resolução)
                let _ = app.emit(
                    "stream:status",
                    StreamStatusPayload {
                        state: "reconnecting".into(),
                        message: Some(format!(
                            "Acesso à tela perdido (DXGI), aguardando recuperação: {}",
                            e
                        )),
                    },
                );
                thread::sleep(Duration::from_millis(500));
            }
        }

        // Pacing rigoroso para respeitar o FPS configurado
        let elapsed = frame_start.elapsed();
        if elapsed < frame_interval {
            thread::sleep(frame_interval - elapsed);
        }
    }

    let _ = app.emit(
        "stream:status",
        StreamStatusPayload {
            state: "ended".into(),
            message: Some("Sessão de captura encerrada".into()),
        },
    );
}

/// Busca o monitor com display_id correspondente, ou o primeiro monitor disponível.
fn find_xcap_monitor(display_id: u32) -> Result<xcap::Monitor, String> {
    let monitors =
        xcap::Monitor::all().map_err(|e| format!("Falha ao enumerar monitores: {}", e))?;

    for (index, monitor) in monitors.iter().enumerate() {
        let id = monitor.id().unwrap_or(index as u32);
        if id == display_id {
            return Ok(monitor.clone());
        }
    }

    monitors
        .into_iter()
        .next()
        .ok_or_else(|| "Nenhum monitor conectado encontrado".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_capture_manager_initial_state() {
        let manager = CaptureManager::new();
        assert!(!manager.is_running());
        assert!(manager.stop().is_ok());
        assert!(!manager.is_running());
    }

    #[test]
    fn test_capture_config_defaults() {
        let config = CaptureConfig::default();
        assert_eq!(config.fps, 30);
        assert_eq!(config.quality, 75);
    }
}
