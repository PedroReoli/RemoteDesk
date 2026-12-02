use crate::{
    encrypted_session::INTERNAL_DATA_KIND,
    native_device::{Device, NativeDevice},
    native_lease::{HumanGrant, Lease},
    relay_wire::Signal,
    session_input::NativeInput,
};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tokio::sync::{mpsc as async_mpsc, watch};
pub enum Command {
    Input(NativeInput),
    Release,
}
#[derive(Clone)]
pub(crate) struct NativeAuditBinding {
    pub pending: crate::native_audit_store::NativeAuditPending,
}
pub struct NativeSession {
    pub lease: Arc<Lease>,
    pub role: String,
    pub stop: watch::Sender<bool>,
    pub outgoing: async_mpsc::Sender<Signal>,
    started: AtomicBool,
    prompting: AtomicBool,
    running: AtomicBool,
    cleanup_unconfirmed: AtomicBool,
    view_open: AtomicBool,
    pause_confirmed: AtomicBool,
    remote_display: Mutex<Option<u32>>,
    commands: Mutex<Option<mpsc::SyncSender<Command>>>,
    failure: Mutex<Option<String>>,
    audit: Mutex<Option<NativeAuditBinding>>,
    sent_frames: AtomicU64,
    dropped_frames: AtomicU64,
    sent_bytes: AtomicU64,
}
#[derive(Clone, Copy, Default)]
pub struct TransferMetrics {
    pub sent_frames: u64,
    pub dropped_frames: u64,
    pub sent_bytes: u64,
}
#[cfg(test)]
#[path = "native_session_tests.rs"]
mod tests;
impl NativeSession {
    pub fn new(
        lease: Arc<Lease>,
        role: &str,
        stop: watch::Sender<bool>,
        outgoing: async_mpsc::Sender<Signal>,
    ) -> Arc<Self> {
        Arc::new(Self {
            lease,
            role: role.into(),
            stop,
            outgoing,
            started: AtomicBool::new(false),
            prompting: AtomicBool::new(false),
            running: AtomicBool::new(false),
            cleanup_unconfirmed: AtomicBool::new(false),
            view_open: AtomicBool::new(false),
            pause_confirmed: AtomicBool::new(false),
            remote_display: Mutex::new(None),
            commands: Mutex::new(None),
            failure: Mutex::new(None),
            audit: Mutex::new(None),
            sent_frames: AtomicU64::new(0),
            dropped_frames: AtomicU64::new(0),
            sent_bytes: AtomicU64::new(0),
        })
    }
    pub fn stop(&self) {
        let _ = self.stop.send(true);
        self.lease.stop();
        self.view_open.store(false, Ordering::SeqCst);
    }
    pub fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
    pub fn io_idle(&self) -> bool {
        !self.running() && !self.cleanup_unconfirmed.load(Ordering::SeqCst)
    }
    pub fn reserve_prompt(self: &Arc<Self>) -> Result<PromptGuard, String> {
        if self.started.load(Ordering::SeqCst)
            || self
                .prompting
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
        {
            return Err("Consentimento de monitor já em andamento ou consumido.".into());
        }
        Ok(PromptGuard(self.clone()))
    }
    pub fn viewing(&self) -> bool {
        self.view_open.load(Ordering::SeqCst)
    }
    pub fn error(&self) -> Option<String> {
        self.failure.lock().ok().and_then(|s| s.clone())
    }
    pub(crate) fn bind_audit(&self, binding: NativeAuditBinding) -> Result<(), String> {
        let mut audit = self
            .audit
            .lock()
            .map_err(|_| "Estado de auditoria indisponível.")?;
        if audit.is_some() {
            return Err("Auditoria nativa já vinculada.".into());
        }
        *audit = Some(binding);
        Ok(())
    }
    pub(crate) fn audit_binding(&self) -> Option<NativeAuditBinding> {
        self.audit.lock().ok().and_then(|binding| binding.clone())
    }
    pub fn shutdown_timeout(&self) {
        if let Ok(mut error) = self.failure.lock() {
            *error = Some("Liberação do driver não confirmada; janela mantida aberta. Confira teclas e botões no host antes de encerrar o processo.".into());
        }
    }
    pub fn remote_display(&self) -> Option<u32> {
        self.remote_display.lock().ok().and_then(|s| *s)
    }
    pub fn transfer_metrics(&self) -> TransferMetrics {
        TransferMetrics {
            sent_frames: self.sent_frames.load(Ordering::SeqCst),
            dropped_frames: self.dropped_frames.load(Ordering::SeqCst),
            sent_bytes: self.sent_bytes.load(Ordering::SeqCst),
        }
    }
    pub fn remote_ready(&self, id: u32) -> Result<(), String> {
        if self.role != "operator" {
            return Err("Mídia remota no papel errado.".into());
        }
        let mut remote = self
            .remote_display
            .lock()
            .map_err(|_| "Estado de monitor indisponível.")?;
        if remote.is_some() {
            return Err("Monitor remoto já vinculado; reconecte para alterar.".into());
        }
        *remote = Some(id);
        Ok(())
    }
    pub fn open_view(&self) -> Result<(), String> {
        if self.role != "operator" || !self.lease.channel_fresh() || self.remote_display().is_none()
        {
            return Err("Tela sem identidade, autorização ou monitor confirmados.".into());
        }
        self.view_open.store(true, Ordering::SeqCst);
        Ok(())
    }
    pub fn can_view(&self, id: u32) -> bool {
        self.role == "operator"
            && self.viewing()
            && self.lease.channel_fresh()
            && self.remote_display() == Some(id)
    }
    pub fn command(&self, command: Command) -> Result<(), String> {
        if self.lease.control_paused() {
            return Ok(());
        }
        self.lease.check(true)?;
        self.commands
            .lock()
            .map_err(|_| "Entrada nativa indisponível.")?
            .as_ref()
            .ok_or("IO não autorizado no host.")?
            .try_send(command)
            .map_err(|_| "Fila de entrada cheia ou encerrada.".into())
    }
    pub fn pause_confirmed(&self) -> bool {
        self.pause_confirmed.load(Ordering::SeqCst)
    }
    pub fn start(self: &Arc<Self>, grant: HumanGrant) -> Result<(), String> {
        self.start_driver(grant, NativeDevice::open)
    }
    #[cfg(test)]
    pub(crate) fn start_test<D: Device + Send + 'static>(
        self: &Arc<Self>,
        grant: HumanGrant,
        device: D,
    ) -> Result<(), String> {
        self.start_driver(grant, move |_, _| Ok(device))
    }
    fn start_driver<D: Device + 'static>(
        self: &Arc<Self>,
        grant: HumanGrant,
        open: impl FnOnce(crate::native_lease::MonitorStamp, bool) -> Result<D, String> + Send + 'static,
    ) -> Result<(), String> {
        if self.role != "agent"
            || self
                .started
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
        {
            return Err("IO não inicia duas vezes nem no operador.".into());
        }
        self.lease.authorize(grant)?;
        let monitor = self.lease.monitor()?;
        let control = self.lease.binding.scope == "CONTROL";
        let (tx, rx) = mpsc::sync_channel(8);
        *self
            .commands
            .lock()
            .map_err(|_| "Estado IO indisponível.")? = Some(tx);
        let shared = self.clone();
        self.running.store(true, Ordering::SeqCst);
        let spawned = std::thread::Builder::new()
            .name("remotedesk-consented-io".into())
            .spawn(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    open(monitor, control).and_then(|driver| shared.run(driver, rx))
                }))
                .unwrap_or_else(|_| {
                    shared.cleanup_unconfirmed.store(true, Ordering::SeqCst);
                    Err("Worker IO interrompido; liberação de entrada não confirmada.".into())
                });
                shared.running.store(false, Ordering::SeqCst);
                if let Err(error) = result {
                    if let Ok(mut slot) = shared.failure.lock() {
                        *slot = Some(error)
                    }
                    shared.stop();
                }
            });
        if spawned.is_err() {
            self.running.store(false, Ordering::SeqCst);
            self.stop();
            return Err("Thread IO indisponível; canal encerrado.".into());
        }
        Ok(())
    }
    pub(super) fn run<D: Device>(
        &self,
        mut device: D,
        rx: mpsc::Receiver<Command>,
    ) -> Result<(), String> {
        self.running.store(true, Ordering::SeqCst);
        let result = self.run_loop(&mut device, rx);
        // Cleanup intentionally needs no authorization: release only keys/buttons
        // this worker actually pressed, including on error/panic unwind via Drop.
        let released = device.release();
        if released.is_err() {
            self.cleanup_unconfirmed.store(true, Ordering::SeqCst);
        }
        drop(device);
        self.running.store(false, Ordering::SeqCst);
        if let Err(error) = released {
            if let Ok(mut slot) = self.failure.lock() {
                *slot = Some(error.clone())
            }
            return Err(error);
        }
        result
    }
    fn run_loop<D: Device>(
        &self,
        device: &mut D,
        rx: mpsc::Receiver<Command>,
    ) -> Result<(), String> {
        self.lease.check(false)?;
        self.outgoing
            .try_send(Signal {
                kind: INTERNAL_DATA_KIND.into(),
                payload: serde_json::json!({"type":"media-ready","displayId":0}).to_string(),
            })
            .map_err(|_| "Canal não aceitou início de mídia.".to_string())?;
        let mut encoder = crate::capture::FrameEncoder::new(65);
        let mut frame_id = 0u64;
        let mut sequence = 0u64;
        let mut next = Instant::now();
        let mut last_input = Instant::now();
        let mut pause_announced = false;
        loop {
            self.lease.check(false)?;
            if self.lease.control_paused() {
                if !self.pause_confirmed() {
                    device.release()?;
                    self.pause_confirmed.store(true, Ordering::SeqCst);
                    eprintln!("[native-session] control-pause-confirmed");
                }
                if !pause_announced {
                    pause_announced = self
                        .outgoing
                        .try_send(Signal {
                            kind: INTERNAL_DATA_KIND.into(),
                            payload: r#"{"type":"control-paused"}"#.into(),
                        })
                        .is_ok();
                }
            }
            match rx.recv_timeout(Duration::from_millis(25)) {
                Ok(Command::Input(event)) => {
                    if !self.lease.control_paused() {
                        let result = self.lease.with_io(true, |p| device.input(p, event));
                        if !self.lease.control_paused() {
                            result?;
                            last_input = Instant::now();
                        }
                    }
                }
                Ok(Command::Release) => device.release()?,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err("Fila IO desconectada.".into())
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            // Never enter a possibly slow capture while holding injected keys.
            // Idle input is released even if transport loss is not detected yet.
            if device.input_pending() {
                if last_input.elapsed() >= Duration::from_millis(100) {
                    device.release()?;
                }
                continue;
            }
            if Instant::now() < next {
                continue;
            }
            next = Instant::now() + Duration::from_millis(66);
            let mut pixels = self.lease.with_io(false, |p| device.capture(p))?;
            use zeroize::Zeroize;
            let timestamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| "Relógio inválido.")?
                .as_millis() as u64;
            let result = bounded_frame(&pixels, &mut encoder, sequence, frame_id, timestamp);
            pixels.as_mut().zeroize();
            let frames = result?;
            frame_id += 1;
            let payloads = frames
                .into_iter()
                .map(|frame| serde_json::to_string(&frame).map_err(|_| "Frame inválido."))
                .collect::<Result<Vec<_>, _>>()?;
            let payload_bytes = payloads.iter().try_fold(0u64, |total, payload| {
                total
                    .checked_add(payload.len() as u64)
                    .ok_or("Contador de mídia esgotado.")
            })?;
            // Entire frame or none; no skipped sequence, backlog or partial enqueue.
            self.lease.check(false)?;
            let Ok(permits) = self.outgoing.try_reserve_many(payloads.len()) else {
                self.dropped_frames.fetch_add(1, Ordering::Relaxed);
                continue;
            };
            self.lease.check(false)?;
            let fragment_count = payloads.len() as u64;
            for (permit, payload) in permits.zip(payloads) {
                permit.send(Signal {
                    kind: INTERNAL_DATA_KIND.into(),
                    payload,
                });
            }
            sequence = sequence
                .checked_add(fragment_count)
                .ok_or("Sequência esgotada.")?;
            self.sent_frames.fetch_add(1, Ordering::SeqCst);
            self.sent_bytes.fetch_add(payload_bytes, Ordering::SeqCst);
        }
    }
}
pub struct PromptGuard(Arc<NativeSession>);
impl Drop for PromptGuard {
    fn drop(&mut self) {
        self.0.prompting.store(false, Ordering::SeqCst)
    }
}
pub(crate) fn bounded_frame(
    pixels: &image::RgbaImage,
    encoder: &mut crate::capture::FrameEncoder,
    seq: u64,
    id: u64,
    timestamp: u64,
) -> Result<Vec<crate::session_frames::Fragment>, String> {
    use zeroize::Zeroize;
    for cap in [640.0, 320.0, 160.0, 80.0] {
        let scale = (cap / f64::from(pixels.width().max(pixels.height()))).min(1.0);
        let width = (f64::from(pixels.width()) * scale).round().max(1.0) as u32;
        let height = (f64::from(pixels.height()) * scale).round().max(1.0) as u32;
        let mut small =
            image::imageops::resize(pixels, width, height, image::imageops::FilterType::Triangle);
        let meta = crate::session_frames::Fragment {
            message_type: "frame".into(),
            seq,
            frame_id: format!("native-{id}"),
            part: 0,
            parts: 1,
            display_id: 0,
            width,
            height,
            format: "jpeg".into(),
            timestamp,
            data: String::new(),
        };
        let result = crate::session_frames::encode_rgba(encoder, meta, &small);
        small.as_mut().zeroize();
        let frames = result?;
        if frames.len() <= 4 {
            return Ok(frames);
        }
    }
    Err("Imagem não cabe no orçamento experimental; sessão encerrada.".into())
}
