//! In-process authorization capability. Renderer values cannot construct a grant.
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
pub const FRESHNESS: Duration = Duration::from_millis(1000);
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    pub origin: String,
    pub request_id: String,
    pub operator_id: String,
    pub device_id: String,
    pub scope: String,
    pub generation: u64,
    pub peer_fingerprint: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
pub struct MonitorStamp {
    pub id: u32,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}
pub struct HumanGrant {
    binding: Binding,
    monitor: MonitorStamp,
}
impl HumanGrant {
    // Only the Windows dialog implementation calls this in production.
    pub(super) fn from_dialog(binding: Binding, monitor: MonitorStamp) -> Self {
        Self { binding, monitor }
    }
}
struct State {
    confirmed: bool,
    guard: Option<Instant>,
    pong: Option<Instant>,
    grant: Option<MonitorStamp>,
}
pub struct Lease {
    pub binding: Binding,
    deadline: Instant,
    freshness_required: bool,
    stopped: AtomicBool,
    control_paused: AtomicBool,
    state: Mutex<State>,
    io: Mutex<()>,
}
pub struct Permit<'a> {
    lease: &'a Lease,
    control: bool,
}
impl Permit<'_> {
    pub fn check(&self) -> Result<(), String> {
        self.lease.check(self.control)
    }
    // Preflight may enumerate monitors/windows. Revocation can arrive while it
    // runs: check again at the syscall boundary, then reject late results.
    pub fn step<T>(
        &self,
        preflight: impl FnOnce() -> Result<(), String>,
        inject: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        self.check()?;
        preflight()?;
        self.check()?;
        let result = inject();
        self.check()?;
        result
    }
}
impl Lease {
    pub fn new(binding: Binding, deadline: Instant) -> Self {
        Self::with_freshness(binding, deadline, true)
    }
    pub fn new_agent(binding: Binding, deadline: Instant) -> Self {
        Self::with_freshness(binding, deadline, false)
    }
    fn with_freshness(binding: Binding, deadline: Instant, freshness_required: bool) -> Self {
        Self {
            binding,
            deadline,
            freshness_required,
            stopped: AtomicBool::new(false),
            control_paused: AtomicBool::new(false),
            state: Mutex::new(State {
                confirmed: false,
                guard: None,
                pong: None,
                grant: None,
            }),
            io: Mutex::new(()),
        }
    }
    pub fn refresh_guard(&self, valid: bool) {
        if !valid {
            self.stop();
            return;
        }
        if let Ok(mut s) = self.state.lock() {
            self.latch_expired(&s);
            s.guard = Some(Instant::now())
        }
    }
    pub fn confirmed(&self) {
        if let Ok(mut s) = self.state.lock() {
            s.confirmed = true
        }
    }
    pub fn fresh_pong(&self) {
        if let Ok(mut s) = self.state.lock() {
            self.latch_expired(&s);
            s.pong = Some(Instant::now())
        }
    }
    fn latch_expired(&self, s: &State) {
        if Instant::now() >= self.deadline
            || (self.freshness_required
                && [s.guard, s.pong]
                    .iter()
                    .flatten()
                    .any(|at| at.elapsed() >= FRESHNESS))
        {
            self.stopped.store(true, Ordering::SeqCst);
        }
    }
    fn fresh(&self, s: &State) -> bool {
        self.latch_expired(s);
        !self.stopped.load(Ordering::SeqCst)
            && Instant::now() < self.deadline
            && s.confirmed
            && (!self.freshness_required
                || [s.guard, s.pong]
                    .iter()
                    .all(|t| t.is_some_and(|t| t.elapsed() < FRESHNESS)))
    }
    pub fn authorize(&self, grant: HumanGrant) -> Result<(), String> {
        let mut s = self.state.lock().map_err(|_| "Lease indisponível.")?;
        if grant.binding != self.binding
            || self.binding.peer_fingerprint.len() != 64
            || !self.fresh(&s)
            || s.grant.is_some()
        {
            return Err("Consentimento fora do vínculo ou conexão sem prova fresca.".into());
        }
        s.grant = Some(grant.monitor);
        Ok(())
    }
    pub fn check(&self, control: bool) -> Result<(), String> {
        let s = self.state.lock().map_err(|_| "Lease indisponível.")?;
        if !self.fresh(&s)
            || s.grant.is_none()
            || (control && (self.binding.scope != "CONTROL" || self.control_paused()))
        {
            return Err("IO sem consentimento local fresco ou permissão.".into());
        }
        Ok(())
    }
    pub fn control_paused(&self) -> bool {
        self.control_paused.load(Ordering::SeqCst)
    }
    pub fn pause_control(&self) -> bool {
        !self.control_paused.swap(true, Ordering::SeqCst)
    }
    pub fn channel_fresh(&self) -> bool {
        self.state.lock().is_ok_and(|s| self.fresh(&s))
    }
    pub fn cipher_confirmed(&self) -> bool {
        self.state.lock().is_ok_and(|s| s.confirmed)
    }
    pub fn remaining_ms(&self) -> u64 {
        self.deadline
            .saturating_duration_since(Instant::now())
            .as_millis() as u64
    }
    pub fn monitor(&self) -> Result<MonitorStamp, String> {
        self.check(false)?;
        self.state
            .lock()
            .map_err(|_| "Lease indisponível.")?
            .grant
            .clone()
            .ok_or("Monitor não consentido.".into())
    }
    pub fn with_io<T>(
        &self,
        control: bool,
        operation: impl FnOnce(&Permit<'_>) -> Result<T, String>,
    ) -> Result<T, String> {
        self.check(control)?;
        let _barrier = self.io.lock().map_err(|_| "Barreira IO indisponível.")?;
        self.check(control)?;
        let permit = Permit {
            lease: self,
            control,
        };
        let result = operation(&permit)?;
        permit.check()?;
        Ok(result)
    }
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        // Never hold network cancellation hostage to a hung OS driver. An already
        // entered native call may finish, but its post-check discards the result.
        if let Ok(_barrier) = self.io.try_lock() {
            if let Ok(mut s) = self.state.lock() {
                s.grant = None
            }
        }
    }
    #[cfg(test)]
    pub fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }
}
#[cfg(test)]
#[path = "native_lease_tests.rs"]
mod tests;
