//! Real OS adapter. No raw IPC route exposes it; every IO step needs a lease permit.
use crate::{
    native_lease::{MonitorStamp, Permit},
    session_input::NativeInput,
};
use enigo::{Axis, Button, Direction, Enigo, Key, Keyboard, Mouse, Settings};
pub trait Device {
    fn capture(&mut self, p: &Permit<'_>) -> Result<image::RgbaImage, String>;
    fn input(&mut self, p: &Permit<'_>, event: NativeInput) -> Result<(), String>;
    fn release(&mut self) -> Result<(), String>;
    fn input_pending(&self) -> bool {
        false
    }
}
pub struct NativeDevice {
    monitor: MonitorStamp,
    enigo: Option<Enigo>,
    keys: Vec<Key>,
    buttons: Vec<Button>,
    focus: Option<(isize, u32)>,
}
struct InputGuard {
    monitor: MonitorStamp,
    focus: Option<(isize, u32)>,
    target: Option<(i32, i32)>,
}
impl InputGuard {
    fn check(&self, p: &Permit<'_>) -> Result<(), String> {
        if crate::native_monitor::exact_monitor(self.monitor.id)?.1 != self.monitor {
            return Err("Monitor mudou durante entrada.".into());
        }
        if let Some((x, y)) = self.target {
            crate::native_pointer::verify_target(p, x, y)?;
        } else {
            let expected_focus = self.focus.ok_or("Entrada de teclado sem janela vinculada.")?;
            if crate::native_pointer::focus_identity(p)? != expected_focus {
                return Err("Janela em foco mudou durante entrada; canal encerrado.".into());
            }
            crate::native_pointer::focused(p, &self.monitor)?;
            if crate::native_pointer::focus_identity(p)? != expected_focus {
                return Err("Foco mudou durante a verificação; entrada recusada.".into());
            }
        }
        p.check()
    }
}
impl NativeDevice {
    pub(crate) fn input_for_window(
        &mut self,
        permit: &Permit<'_>,
        target: (isize, u32),
        input: NativeInput,
    ) -> Result<(), String> {
        self.bind_keyboard_target(permit, target)?;
        self.input(permit, input)
    }

    fn bind_keyboard_target(&mut self, permit: &Permit<'_>, target: (isize, u32)) -> Result<(), String> {
        if crate::native_pointer::focus_identity(permit)? != target {
            return Err("FOCUS_NOT_CONFIRMED: A janela de destino perdeu o foco.".to_owned());
        }
        if self.focus.is_some_and(|held| held != target) {
            return Err("FOCUS_NOT_CONFIRMED: Há entrada pendente em outra janela.".to_owned());
        }
        self.focus = Some(target);
        Ok(())
    }

    pub(crate) fn press_key_for_window(
        &mut self,
        permit: &Permit<'_>,
        target: (isize, u32),
        key: Key,
        modifiers: &[Key],
    ) -> Result<(), String> {
        self.bind_keyboard_target(permit, target)?;
        for &modifier in modifiers {
            self.key(permit, modifier, true)?;
        }
        self.key(permit, key, true)?;
        self.key(permit, key, false)?;
        for &modifier in modifiers.iter().rev() {
            self.key(permit, modifier, false)?;
        }
        if self.keys.is_empty() && self.buttons.is_empty() {
            self.focus = None;
        }
        Ok(())
    }

    fn guard(&self, target: Option<(i32, i32)>) -> Result<InputGuard, String> {
        Ok(InputGuard {
            monitor: self.monitor.clone(),
            focus: self.focus,
            target,
        })
    }
    pub fn open(monitor: MonitorStamp, control: bool) -> Result<Self, String> {
        Ok(Self {
            monitor,
            enigo: if control {
                Some(
                    Enigo::new(&Settings::default())
                        .map_err(|_| "Driver de entrada indisponível.")?,
                )
            } else {
                None
            },
            keys: Vec::new(),
            buttons: Vec::new(),
            focus: None,
        })
    }
    fn geometry(&self) -> Result<(), String> {
        if crate::native_monitor::exact_monitor(self.monitor.id)?.1 != self.monitor {
            return Err("Monitor removido ou alterado; sessão encerrada.".into());
        }
        Ok(())
    }
    fn key(&mut self, p: &Permit<'_>, key: Key, down: bool) -> Result<(), String> {
        p.check()?;
        if down {
            crate::native_pointer::focused(p, &self.monitor)?;
            if self.keys.contains(&key) {
                return Ok(());
            }
            // Track before IO: cleanup still attempts release if a driver fails halfway.
            self.keys.push(key);
            let guard = self.guard(None)?;
            p.step(
                || guard.check(p),
                || {
                    self.enigo
                        .as_mut()
                        .ok_or("Entrada não autorizada.")?
                        .key(key, Direction::Press)
                        .map_err(|_| "Falha ao pressionar tecla.".to_string())
                },
            )?;
        } else if self.keys.contains(&key) {
            let guard = self.guard(None)?;
            p.step(
                || guard.check(p),
                || {
                    self.enigo
                        .as_mut()
                        .ok_or("Entrada não autorizada.")?
                        .key(key, Direction::Release)
                        .map_err(|_| "Falha ao liberar tecla.".to_string())
                },
            )?;
            self.keys.retain(|k| k != &key);
        }
        Ok(())
    }
    fn button(
        &mut self,
        p: &Permit<'_>,
        button: Button,
        down: bool,
        target: (i32, i32),
    ) -> Result<(), String> {
        p.check()?;
        if down {
            if self.buttons.contains(&button) {
                return Ok(());
            }
            self.buttons.push(button);
            let guard = self.guard(Some(target))?;
            p.step(
                || guard.check(p),
                || {
                    self.enigo
                        .as_mut()
                        .ok_or("Entrada não autorizada.")?
                        .button(button, Direction::Press)
                        .map_err(|_| "Falha ao pressionar botão.".to_string())
                },
            )?;
        } else if self.buttons.contains(&button) {
            let guard = self.guard(Some(target))?;
            p.step(
                || guard.check(p),
                || {
                    self.enigo
                        .as_mut()
                        .ok_or("Entrada não autorizada.")?
                        .button(button, Direction::Release)
                        .map_err(|_| "Falha ao liberar botão.".to_string())
                },
            )?;
            self.buttons.retain(|b| b != &button)
        }
        Ok(())
    }
}
impl Device for NativeDevice {
    fn input_pending(&self) -> bool {
        !self.keys.is_empty() || !self.buttons.is_empty()
    }
    fn capture(&mut self, p: &Permit<'_>) -> Result<image::RgbaImage, String> {
        p.check()?;
        let (monitor, stamp) = crate::native_monitor::exact_monitor(self.monitor.id)?;
        if stamp != self.monitor {
            return Err("Monitor mudou; captura recusada.".into());
        }
        let image = monitor
            .capture_image()
            .map_err(|_| "Captura do monitor falhou; sessão encerrada.")?;
        p.check()?;
        if image.width() != stamp.width || image.height() != stamp.height {
            return Err("Geometria da imagem mudou.".into());
        }
        Ok(image)
    }
    fn input(&mut self, p: &Permit<'_>, event: NativeInput) -> Result<(), String> {
        self.geometry()?;
        match event {
            NativeInput::Mouse(m) => {
                let (x, y) = crate::native_pointer::coordinates(&self.monitor, m.x_norm, m.y_norm)?;
                p.step(
                    || {
                        self.geometry()?;
                        p.check()
                    },
                    || crate::native_pointer::move_cursor(p, x, y),
                )?;
                let b = match m.button.as_deref() {
                    Some("right") => Button::Right,
                    Some("middle") => Button::Middle,
                    _ => Button::Left,
                };
                match m.kind.as_str() {
                    "move" => {}
                    "down" => self.button(p, b, true, (x, y))?,
                    "up" => self.button(p, b, false, (x, y))?,
                    "click" | "double_click" => {
                        for _ in 0..if m.kind == "double_click" { 2 } else { 1 } {
                            self.geometry()?;
                            crate::native_pointer::verify_target(p, x, y)?;
                            self.button(p, b, true, (x, y))?;
                            self.button(p, b, false, (x, y))?;
                        }
                    }
                    "scroll" => {
                        for (delta, axis) in
                            [(m.delta_x, Axis::Horizontal), (m.delta_y, Axis::Vertical)]
                        {
                            if let Some(delta) = delta {
                                self.geometry()?;
                                crate::native_pointer::verify_target(p, x, y)?;
                                let guard = self.guard(Some((x, y)))?;
                                p.step(
                                    || guard.check(p),
                                    || {
                                        self.enigo
                                            .as_mut()
                                            .ok_or("Entrada indisponível.")?
                                            .scroll(delta.round() as i32, axis)
                                            .map_err(|_| "Falha ao rolar.".to_string())
                                    },
                                )?;
                            }
                        }
                    }
                    _ => return Err("Mouse não validado.".into()),
                }
            }
            NativeInput::Keyboard(k) => {
                crate::native_pointer::external_foreground(p)?;
                let focus = crate::native_pointer::focus_identity(p)?;
                if self.focus.is_some_and(|held| held != focus) {
                    return Err("Foco alterado com entrada pendente; sessão encerrada.".into());
                }
                self.focus = Some(focus);
                crate::native_pointer::focused(p, &self.monitor)?;
                for (key, down) in [
                    (Key::Alt, k.alt),
                    (Key::Control, k.ctrl),
                    (Key::Shift, k.shift),
                    (Key::Meta, k.meta),
                ] {
                    self.key(p, key, down)?
                }
                if k.kind == "type" {
                    for character in k.text.as_deref().ok_or("Texto ausente.")?.chars() {
                        crate::native_pointer::focused(p, &self.monitor)?;
                        let guard = self.guard(None)?;
                        p.step(
                            || guard.check(p),
                            || {
                                self.enigo
                                    .as_mut()
                                    .ok_or("Entrada indisponível.")?
                                    .text(&character.to_string())
                                    .map_err(|_| "Falha ao digitar.".to_string())
                            },
                        )?;
                    }
                } else {
                    let key = crate::input::keyboard::map_key_to_enigo(
                        k.key.as_deref().ok_or("Tecla ausente.")?,
                        k.code.as_deref(),
                    )
                    .ok_or("Tecla não suportada.")?;
                    self.key(p, key, k.kind == "down")?;
                }
            }
        }
        if self.keys.is_empty() && self.buttons.is_empty() {
            self.focus = None;
        }
        Ok(())
    }
    fn release(&mut self) -> Result<(), String> {
        let Some(enigo) = self.enigo.as_mut() else {
            return Ok(());
        };
        let mut failed = false;
        let mut keys = Vec::new();
        let mut buttons = Vec::new();
        for key in self.keys.drain(..).rev() {
            if enigo.key(key, Direction::Release).is_err() {
                failed = true;
                keys.push(key)
            }
        }
        for button in self.buttons.drain(..).rev() {
            if enigo.button(button, Direction::Release).is_err() {
                failed = true;
                buttons.push(button)
            }
        }
        self.keys = keys;
        self.buttons = buttons;
        if !failed {
            self.focus = None;
        }
        if failed {
            return Err("Falha ao liberar entrada; confira teclas e botões no host.".into());
        }
        Ok(())
    }
}
impl Drop for NativeDevice {
    fn drop(&mut self) {
        let _ = self.release();
    }
}

#[cfg(all(test, windows))]
mod physical_smoke_tests {
    use super::*;
    use crate::input::MouseInputPayload;
    use crate::native_lease::{Binding, HumanGrant, Lease};
    use crate::session_input::NativeInput;
    use std::{sync::Arc, thread, time::Duration};
    use zeroize::Zeroize;

    fn current_cursor() -> windows_sys::Win32::Foundation::POINT {
        let mut point = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
        assert_ne!(
            unsafe {
                windows_sys::Win32::UI::WindowsAndMessaging::GetPhysicalCursorPos(&mut point)
            },
            0,
            "physical cursor position"
        );
        point
    }

    #[test]
    #[ignore = "captures the current physical Windows desktop; run explicitly on an authorized host"]
    fn captures_real_monitor_without_persisting_pixels_and_stops_after_revocation() {
        let monitor_id = xcap::Monitor::all()
            .expect("physical monitor enumeration")
            .first()
            .expect("at least one physical monitor")
            .id()
            .expect("stable physical monitor id");
        let (_, stamp) =
            crate::native_monitor::exact_monitor(monitor_id).expect("physical monitor geometry");
        let binding = Binding {
            origin: "physical-capture-smoke-test".into(),
            request_id: "local-explicit-run".into(),
            operator_id: "local-operator".into(),
            device_id: "local-device".into(),
            scope: "VIEW".into(),
            generation: 1,
            peer_fingerprint: "a".repeat(64),
        };
        let lease = Arc::new(Lease::new(
            binding.clone(),
            std::time::Instant::now() + Duration::from_secs(10),
        ));
        lease.confirmed();
        lease.refresh_guard(true);
        lease.fresh_pong();
        lease
            .authorize(HumanGrant::from_dialog(binding, stamp.clone()))
            .expect("test-only local grant");

        let refresh_lease = Arc::clone(&lease);
        let refresher = thread::spawn(move || {
            for _ in 0..40 {
                if !refresh_lease.channel_fresh() {
                    break;
                }
                refresh_lease.refresh_guard(true);
                refresh_lease.fresh_pong();
                thread::sleep(Duration::from_millis(50));
            }
        });
        let mut device = NativeDevice::open(stamp.clone(), false).expect("VIEW device");
        let captured = lease.with_io(false, |permit| device.capture(permit));
        let mut pixels = captured.expect("physical screen capture through native lease");

        assert_eq!(
            (pixels.width(), pixels.height()),
            (stamp.width, stamp.height)
        );
        assert_eq!(
            pixels.as_raw().len() as u64,
            u64::from(stamp.width) * u64::from(stamp.height) * 4
        );
        assert!(pixels.as_raw().iter().any(|byte| *byte != 0));
        let mut encoder = crate::capture::FrameEncoder::new(40);
        let encoded = crate::native_session::bounded_frame(&pixels, &mut encoder, 0, 0, 1);
        pixels.as_mut().zeroize();
        lease.stop();
        refresher.join().expect("freshness worker");
        let fragments = encoded.expect("production JPEG frame budget");
        assert!((1..=4).contains(&fragments.len()));
        let encoded_size = (fragments[0].width, fragments[0].height);
        let mut assembler = crate::session_frames::FrameAssembler::default();
        let mut payload = None;
        for fragment in fragments {
            payload = assembler
                .push(fragment, std::time::Instant::now())
                .expect("production JPEG fragment validation");
        }
        let payload = payload.expect("complete physical JPEG frame");
        assert_eq!((payload.width, payload.height), encoded_size);
        println!(
            "physical capture and production JPEG round trip succeeded: {}x{} -> {}x{}; pixels were not persisted",
            stamp.width, stamp.height, payload.width, payload.height
        );
        assert!(lease
            .with_io(false, |permit| device.capture(permit))
            .is_err());
    }

    #[test]
    #[ignore = "invokes a no-op physical cursor move; run explicitly on an authorized idle host"]
    fn invokes_real_control_path_without_changing_cursor_position() {
        let before = current_cursor();
        let stamp = xcap::Monitor::all()
            .expect("physical monitor enumeration")
            .into_iter()
            .filter_map(|monitor| monitor.id().ok())
            .filter_map(|id| {
                crate::native_monitor::exact_monitor(id)
                    .ok()
                    .map(|(_, stamp)| stamp)
            })
            .find(|stamp| {
                let right = i64::from(stamp.x) + i64::from(stamp.width);
                let bottom = i64::from(stamp.y) + i64::from(stamp.height);
                i64::from(before.x) >= i64::from(stamp.x)
                    && i64::from(before.x) < right
                    && i64::from(before.y) >= i64::from(stamp.y)
                    && i64::from(before.y) < bottom
            })
            .expect("cursor inside an exact physical monitor");
        let x_norm = f64::from(before.x - stamp.x) / f64::from(stamp.width - 1);
        let y_norm = f64::from(before.y - stamp.y) / f64::from(stamp.height - 1);
        assert_eq!(
            crate::native_pointer::coordinates(&stamp, x_norm, y_norm)
                .expect("same physical cursor coordinate"),
            (before.x, before.y)
        );

        let binding = Binding {
            origin: "physical-input-smoke-test".into(),
            request_id: "local-explicit-control-run".into(),
            operator_id: "local-operator".into(),
            device_id: "local-device".into(),
            scope: "CONTROL".into(),
            generation: 1,
            peer_fingerprint: "b".repeat(64),
        };
        let lease = Arc::new(Lease::new(
            binding.clone(),
            std::time::Instant::now() + Duration::from_secs(5),
        ));
        lease.confirmed();
        lease.refresh_guard(true);
        lease.fresh_pong();
        lease
            .authorize(HumanGrant::from_dialog(binding, stamp.clone()))
            .expect("test-only local CONTROL grant");
        let mut device = NativeDevice::open(stamp, true).expect("CONTROL device");
        let event = NativeInput::Mouse(MouseInputPayload {
            kind: "move".into(),
            x_norm,
            y_norm,
            button: None,
            delta_x: None,
            delta_y: None,
        });
        lease
            .with_io(true, |permit| device.input(permit, event))
            .expect("no-op physical cursor move through production guard");
        let after = current_cursor();
        assert_eq!((after.x, after.y), (before.x, before.y));
        assert!(!device.input_pending());
        lease.stop();
        assert!(lease
            .with_io(true, |permit| device.input(
                permit,
                NativeInput::Mouse(MouseInputPayload {
                    kind: "move".into(),
                    x_norm,
                    y_norm,
                    button: None,
                    delta_x: None,
                    delta_y: None,
                })
            ))
            .is_err());
        println!("physical CONTROL path invoked at the existing cursor position; no click, scroll or key was sent");
    }
}

#[cfg(all(test, windows))]
#[path = "physical_input_tests.rs"]
mod physical_input_tests;
