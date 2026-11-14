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
    focus: (isize, u32),
    target: Option<(i32, i32)>,
}
impl InputGuard {
    fn check(&self, p: &Permit<'_>) -> Result<(), String> {
        if crate::native_monitor::exact_monitor(self.monitor.id)?.1 != self.monitor {
            return Err("Monitor mudou durante entrada.".into());
        }
        if crate::native_pointer::focus_identity(p)? != self.focus {
            return Err("Janela em foco mudou durante entrada; canal encerrado.".into());
        }
        if let Some((x, y)) = self.target {
            crate::native_pointer::verify_target(p, x, y)?;
        } else {
            crate::native_pointer::focused(p, &self.monitor)?;
        }
        if crate::native_pointer::focus_identity(p)? != self.focus {
            return Err("Foco mudou durante a verificação; entrada recusada.".into());
        }
        p.check()
    }
}
impl NativeDevice {
    fn guard(&self, target: Option<(i32, i32)>) -> Result<InputGuard, String> {
        Ok(InputGuard {
            monitor: self.monitor.clone(),
            focus: self.focus.ok_or("Entrada sem janela vinculada.")?,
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
            crate::native_pointer::external_foreground(p)?;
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
        crate::native_pointer::external_foreground(p)?;
        self.geometry()?;
        let focus = crate::native_pointer::focus_identity(p)?;
        if self.focus.is_some_and(|held| held != focus) {
            return Err("Foco alterado com entrada pendente; sessão encerrada.".into());
        }
        self.focus = Some(focus);
        match event {
            NativeInput::Mouse(m) => {
                let (x, y) = crate::native_pointer::coordinates(&self.monitor, m.x_norm, m.y_norm)?;
                let guard = self.guard(None)?;
                p.step(
                    || guard.check(p),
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
