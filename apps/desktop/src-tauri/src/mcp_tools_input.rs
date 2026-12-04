use crate::{
    input::{keyboard::KeyboardInputPayload, mouse::MouseInputPayload},
    mcp_agent_session::AgentSessionManager,
    native_device::{Device, NativeDevice},
    native_monitor::exact_monitor,
    session_input::NativeInput,
};
use enigo::Key;
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_TYPE_CHARS: usize = 500;
const MAX_SCROLL_DELTA: f64 = 15.0;
const MAX_KEY_SEQUENCE: usize = 8;
static MCP_KEYBOARD: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClickArgs {
    pub frame_id: String,
    pub x: f64,
    pub y: f64,
    #[serde(default = "default_left")]
    pub button: String,
    #[serde(default)]
    pub double_click: bool,
}

fn default_left() -> String {
    "left".to_owned()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DragArgs {
    pub frame_id: String,
    pub start_x: f64,
    pub start_y: f64,
    pub end_x: f64,
    pub end_y: f64,
    #[serde(default = "default_left")]
    pub button: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollArgs {
    pub frame_id: String,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub delta_x: f64,
    #[serde(default)]
    pub delta_y: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeArgs {
    pub hwnd: Option<isize>,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PressKeyArgs {
    pub hwnd: Option<isize>,
    pub key: String,
    #[serde(default)]
    pub then: Vec<String>,
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub meta: bool,
}

#[derive(serde::Deserialize)]
pub struct PressKeysArgs {
    hwnd: isize,
    keys: Vec<String>,
}

impl TryFrom<PressKeysArgs> for PressKeyArgs {
    type Error = String;

    fn try_from(args: PressKeysArgs) -> Result<Self, Self::Error> {
        if args.hwnd <= 0 {
            return Err("Informe um HWND válido para a sequência.".into());
        }
        let mut keys = args.keys.into_iter();
        let key = keys.next().ok_or("Informe pelo menos uma tecla.")?;
        Ok(Self {
            hwnd: Some(args.hwnd),
            key,
            then: keys.collect(),
            ctrl: false,
            alt: false,
            shift: false,
            meta: false,
        })
    }
}

pub struct KeyboardFailure {
    pub message: String,
    pub keys_sent: usize,
}

impl From<String> for KeyboardFailure {
    fn from(message: String) -> Self {
        Self { message, keys_sent: 0 }
    }
}

impl From<&str> for KeyboardFailure {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

pub fn image_to_norm(x: f64, y: f64, width: u32, height: u32) -> Result<(f64, f64), String> {
    if !x.is_finite() || !y.is_finite() || width == 0 || height == 0 {
        return Err("Coordenadas inválidas.".to_owned());
    }
    if x < 0.0 || y < 0.0 || x >= f64::from(width) || y >= f64::from(height) {
        return Err(format!(
            "Coordenadas ({x}, {y}) fora dos limites da captura ({width}×{height})."
        ));
    }
    let denom_x = f64::from(width.saturating_sub(1).max(1));
    let denom_y = f64::from(height.saturating_sub(1).max(1));
    Ok(((x / denom_x).clamp(0.0, 1.0), (y / denom_y).clamp(0.0, 1.0)))
}

#[cfg(windows)]
pub(crate) fn verify_safe_input_environment(expected_window: Option<isize>) -> Result<Option<(isize, u32)>, String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
        System::{
            StationsAndDesktops::{CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, UOI_NAME},
            Threading::{OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION},
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    };

    const DESKTOP_READOBJECTS: u32 = 0x0001;
    let desk = unsafe { OpenInputDesktop(0, 0, DESKTOP_READOBJECTS) };
    if desk.is_null() {
        return Err(
            "Entrada bloqueada: área de trabalho segura (UAC/Winlogon) ou tela de bloqueio ativa."
                .to_owned(),
        );
    }
    let mut name_buf = [0u16; 128];
    let mut needed = 0u32;
    let ok = unsafe {
        GetUserObjectInformationW(
            desk,
            UOI_NAME as i32,
            name_buf.as_mut_ptr().cast(),
            (name_buf.len() * 2) as u32,
            &mut needed,
        )
    } != 0;
    unsafe { CloseDesktop(desk) };
    if !ok {
        return Err("Não foi possível verificar o desktop ativo para entrada.".to_owned());
    }
    let len = name_buf
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(name_buf.len());
    let desk_name = String::from_utf16_lossy(&name_buf[..len]);
    if !desk_name.eq_ignore_ascii_case("Default") {
        return Err(format!(
            "Entrada bloqueada no desktop '{desk_name}' (área de trabalho segura)."
        ));
    }
    let Some(expected_window) = expected_window else { return Ok(None) };

    let hwnd = unsafe { GetForegroundWindow() };
    if expected_window == 0 || hwnd as isize != expected_window {
        return Err("FOCUS_NOT_CONFIRMED: Ative a janela de destino antes de enviar teclas.".to_owned());
    }
    let mut pid = 0u32;
    if hwnd.is_null()
        || unsafe { GetWindowThreadProcessId(hwnd, &mut pid) } == 0
        || pid == 0
        || pid == std::process::id()
    {
        return Err(
            "Entrada bloqueada: janela em foco pertence ao RemoteDesk ou não é verificável."
                .to_owned(),
        );
    }

    let proc_handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if proc_handle.is_null() {
        return Err(
            "Entrada bloqueada: janela em foco protegida ou com elevação (UAC).".to_owned(),
        );
    }
    let mut token = std::ptr::null_mut();
    let tok_ok = unsafe { OpenProcessToken(proc_handle, TOKEN_QUERY, &mut token) } != 0;
    unsafe { CloseHandle(proc_handle) };
    if !tok_ok || token.is_null() {
        return Err("Entrada bloqueada: não foi possível verificar elevação do destino.".to_owned());
    }
    let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
    let mut ret_len = 0u32;
    let info_ok = unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            (&mut elevation as *mut TOKEN_ELEVATION).cast(),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        )
    } != 0;
    unsafe { CloseHandle(token) };
    if !info_ok || elevation.TokenIsElevated != 0 {
        return Err("Entrada bloqueada: janela em foco está elevada (UAC/Administrador).".to_owned());
    }
    Ok(Some((expected_window, pid)))
}

#[cfg(not(windows))]
fn verify_safe_input_environment(_: Option<isize>) -> Result<Option<(isize, u32)>, String> {
    Err("Entrada nativa exige Windows.".to_owned())
}

fn verify_keyboard_target(
    explicit: Option<isize>,
    observed: Option<(isize, u32)>,
) -> Result<(isize, u32), String> {
    let hwnd = explicit.or_else(|| observed.map(|(hwnd, _)| hwnd))
        .filter(|hwnd| *hwnd != 0)
        .ok_or("KEYBOARD_TARGET_REQUIRED: Informe um hwnd válido ou chame remotedesk_get_active_window para confirmar a janela de destino nesta sessão.")?;
    let current = verify_safe_input_environment(Some(hwnd))?
        .ok_or("FOCUS_NOT_CONFIRMED: Janela de destino não verificável.")?;
    if explicit.is_none() && observed != Some(current) {
        return Err("FOCUS_NOT_CONFIRMED: A janela consultada mudou. Confirme novamente a janela de destino.".to_owned());
    }
    Ok(current)
}

fn validate_button(button: &str) -> Result<String, String> {
    match button.trim().to_ascii_lowercase().as_str() {
        "left" => Ok("left".to_owned()),
        "right" => Ok("right".to_owned()),
        "middle" => Ok("middle".to_owned()),
        _ => Err("Botão inválido. Use 'left', 'right' ou 'middle'.".to_owned()),
    }
}

pub fn execute_click(manager: &AgentSessionManager, args: ClickArgs) -> Result<Value, String> {
    let button = validate_button(&args.button)?;
    verify_safe_input_environment(None)?;
    manager.with_session(|s| {
        if !s.permissions.screen_view || !s.permissions.input_control {
            return Err("Permissões de tela e controle são necessárias para clicar.".to_owned());
        }
        if s.control_paused {
            return Err("Controle pausado pelo usuário no RemoteDesk.".to_owned());
        }
        s.check_input_rate()?;
        let frame = s.find_fresh_frame(&args.frame_id)?;
        let selected = s
            .selected_monitor
            .as_ref()
            .ok_or_else(|| "Nenhum monitor selecionado.".to_owned())?;
        if &frame.monitor != selected || exact_monitor(frame.monitor.id)?.1 != frame.monitor {
            return Err(
                "Monitor alterado ou trocado desde a captura. Capture uma nova tela.".to_owned(),
            );
        }
        let (x_norm, y_norm) =
            image_to_norm(args.x, args.y, frame.image_width, frame.image_height)?;
        eprintln!(
            "[remotedesk][click] frame={} img={}x{} click=({},{}) norm=({:.4},{:.4}) monitor={} ({},{}) {}x{}",
            frame.frame_id,
            frame.image_width,
            frame.image_height,
            args.x,
            args.y,
            x_norm,
            y_norm,
            frame.monitor.id,
            frame.monitor.x,
            frame.monitor.y,
            frame.monitor.width,
            frame.monitor.height
        );
        let lease = s
            .lease
            .clone()
            .ok_or_else(|| "Lease nativa de controle indisponível.".to_owned())?;
        if s.device.is_none() {
            s.device = Some(NativeDevice::open(frame.monitor.clone(), true)?);
        }
        lease.refresh_guard(true);
        lease.fresh_pong();
        let dev = s.device.as_mut().unwrap();
        let kind = if args.double_click {
            "double_click"
        } else {
            "click"
        };
        let res = lease.with_io(true, |permit| {
            dev.input(
                permit,
                NativeInput::Mouse(MouseInputPayload {
                    kind: kind.to_owned(),
                    x_norm,
                    y_norm,
                    button: Some(button.clone()),
                    delta_x: None,
                    delta_y: None,
                }),
            )
        });
        if res.is_err() {
            let _ = dev.release();
        }
        res?;
        Ok(json!({ "ok": true, "kind": kind, "button": button, "x": args.x, "y": args.y }))
    })
}

pub fn execute_drag(manager: &AgentSessionManager, args: DragArgs) -> Result<Value, String> {
    let button = validate_button(&args.button)?;
    verify_safe_input_environment(None)?;
    manager.with_session(|s| {
        if !s.permissions.screen_view || !s.permissions.input_control {
            return Err("Permissões de tela e controle são necessárias para arrastar.".to_owned());
        }
        if s.control_paused {
            return Err("Controle pausado pelo usuário no RemoteDesk.".to_owned());
        }
        s.check_input_rate()?;
        let frame = s.find_fresh_frame(&args.frame_id)?;
        let selected = s
            .selected_monitor
            .as_ref()
            .ok_or_else(|| "Nenhum monitor selecionado.".to_owned())?;
        if &frame.monitor != selected || exact_monitor(frame.monitor.id)?.1 != frame.monitor {
            return Err(
                "Monitor alterado ou trocado desde a captura. Capture uma nova tela.".to_owned(),
            );
        }
        let (sx, sy) = image_to_norm(
            args.start_x,
            args.start_y,
            frame.image_width,
            frame.image_height,
        )?;
        let (ex, ey) =
            image_to_norm(args.end_x, args.end_y, frame.image_width, frame.image_height)?;
        let lease = s
            .lease
            .clone()
            .ok_or_else(|| "Lease nativa de controle indisponível.".to_owned())?;
        if s.device.is_none() {
            s.device = Some(NativeDevice::open(frame.monitor.clone(), true)?);
        }
        lease.refresh_guard(true);
        lease.fresh_pong();
        let dev = s.device.as_mut().unwrap();
        let steps = [
            ("move", sx, sy),
            ("down", sx, sy),
            ("move", ex, ey),
            ("up", ex, ey),
        ];
        for (kind, nx, ny) in steps {
            let res = lease.with_io(true, |permit| {
                dev.input(
                    permit,
                    NativeInput::Mouse(MouseInputPayload {
                        kind: kind.to_owned(),
                        x_norm: nx,
                        y_norm: ny,
                        button: Some(button.clone()),
                        delta_x: None,
                        delta_y: None,
                    }),
                )
            });
            if let Err(err) = res {
                let _ = dev.release();
                return Err(err);
            }
        }
        Ok(json!({ "ok": true, "button": button }))
    })
}

pub fn execute_scroll(manager: &AgentSessionManager, args: ScrollArgs) -> Result<Value, String> {
    if !args.delta_x.is_finite() || !args.delta_y.is_finite() {
        return Err("Deltas de rolagem inválidos.".to_owned());
    }
    verify_safe_input_environment(None)?;
    manager.with_session(|s| {
        if !s.permissions.screen_view || !s.permissions.input_control {
            return Err("Permissões de tela e controle são necessárias para rolar.".to_owned());
        }
        if s.control_paused {
            return Err("Controle pausado pelo usuário no RemoteDesk.".to_owned());
        }
        s.check_input_rate()?;
        let frame = s.find_fresh_frame(&args.frame_id)?;
        let selected = s
            .selected_monitor
            .as_ref()
            .ok_or_else(|| "Nenhum monitor selecionado.".to_owned())?;
        if &frame.monitor != selected || exact_monitor(frame.monitor.id)?.1 != frame.monitor {
            return Err(
                "Monitor alterado ou trocado desde a captura. Capture uma nova tela.".to_owned(),
            );
        }
        let (x_norm, y_norm) =
            image_to_norm(args.x, args.y, frame.image_width, frame.image_height)?;
        eprintln!(
            "[remotedesk][click] frame={} img={}x{} click=({},{}) norm=({:.4},{:.4}) monitor={} ({},{}) {}x{}",
            frame.frame_id,
            frame.image_width,
            frame.image_height,
            args.x,
            args.y,
            x_norm,
            y_norm,
            frame.monitor.id,
            frame.monitor.x,
            frame.monitor.y,
            frame.monitor.width,
            frame.monitor.height
        );
        let dx = args.delta_x.clamp(-MAX_SCROLL_DELTA, MAX_SCROLL_DELTA);
        let dy = args.delta_y.clamp(-MAX_SCROLL_DELTA, MAX_SCROLL_DELTA);
        let lease = s
            .lease
            .clone()
            .ok_or_else(|| "Lease nativa de controle indisponível.".to_owned())?;
        if s.device.is_none() {
            s.device = Some(NativeDevice::open(frame.monitor.clone(), true)?);
        }
        lease.refresh_guard(true);
        lease.fresh_pong();
        let dev = s.device.as_mut().unwrap();
        let res = lease.with_io(true, |permit| {
            dev.input(
                permit,
                NativeInput::Mouse(MouseInputPayload {
                    kind: "scroll".to_owned(),
                    x_norm,
                    y_norm,
                    button: None,
                    delta_x: if dx != 0.0 { Some(dx) } else { None },
                    delta_y: if dy != 0.0 { Some(dy) } else { None },
                }),
            )
        });
        if res.is_err() {
            let _ = dev.release();
        }
        res?;
        Ok(json!({ "ok": true, "deltaX": dx, "deltaY": dy }))
    })
}

pub fn execute_type(manager: &AgentSessionManager, args: TypeArgs) -> Result<Value, String> {
    let _keyboard = MCP_KEYBOARD.try_lock().map_err(|_| "Já há um comando de teclado em andamento.")?;
    if args.text.is_empty() || args.text.contains('\0') {
        return Err("Texto vazio ou inválido.".to_owned());
    }
    if args.text.chars().count() > MAX_TYPE_CHARS {
        return Err(format!(
            "Texto excede o limite de {MAX_TYPE_CHARS} caracteres por chamada."
        ));
    }
    manager.with_session(|s| {
        if !s.permissions.input_control {
            return Err("Permissão de controle de teclado não concedida.".to_owned());
        }
        if s.control_paused {
            return Err("Controle pausado pelo usuário no RemoteDesk.".to_owned());
        }
        let target = verify_keyboard_target(args.hwnd, s.keyboard_target)?;
        s.check_input_rate()?;
        let stamp = s
            .selected_monitor
            .clone()
            .ok_or_else(|| "Nenhum monitor autorizado selecionado.".to_owned())?;
        let lease = s
            .lease
            .clone()
            .ok_or_else(|| "Lease nativa de controle indisponível.".to_owned())?;
        if s.device.is_none() {
            s.device = Some(NativeDevice::open(stamp, true)?);
        }
        lease.refresh_guard(true);
        lease.fresh_pong();
        let dev = s.device.as_mut().unwrap();
        let char_count = args.text.chars().count();
        let res = lease.with_io(true, |permit| {
            dev.input_for_window(
                permit,
                target,
                NativeInput::Keyboard(KeyboardInputPayload {
                    kind: "type".to_owned(),
                    key: None,
                    code: None,
                    text: Some(args.text),
                    alt: false,
                    ctrl: false,
                    shift: false,
                    meta: false,
                }),
            )
        });
        if res.is_err() {
            let _ = dev.release();
        }
        res?;
        Ok(json!({ "ok": true, "charsTyped": char_count }))
    })
}

pub async fn execute_press_key(
    manager: &AgentSessionManager,
    args: PressKeyArgs,
) -> Result<Value, KeyboardFailure> {
    let _keyboard = MCP_KEYBOARD.try_lock().map_err(|_| "Já há um comando de teclado em andamento.")?;
    let keys = key_sequence(&args)?;
    let epoch = if keys.len() > 1 {
        Some(crate::mcp_hotkeys::physical_input_epoch().ok_or("Detecção de entrada local indisponível. Envie uma tecla por chamada.")?)
    } else {
        None
    };
    let (session_id, generation, target, strokes) = manager.with_session(|s| {
        if !s.permissions.input_control || s.control_paused {
            return Err("Controle pausado ou permissão de teclado indisponível.".to_owned());
        }
        let target = verify_keyboard_target(args.hwnd, s.keyboard_target)?;
        let strokes = keys.iter().map(|key| keyboard_stroke(key, &args, target)).collect::<Result<Vec<_>, _>>()?;
        Ok((s.session_id.clone(), s.generation, target, strokes))
    })?;
    for (sent, (key, modifiers)) in strokes.into_iter().enumerate() {
        if sent > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
        }
        if let Err(error) = manager.with_session(|s| {
            if s.session_id != session_id || s.generation != generation || !s.permissions.input_control {
                return Err("A autorização ou o monitor mudou durante a entrada.".into());
            }
            if s.control_paused {
                return Err("Controle pausado pelo usuário no RemoteDesk.".into());
            }
            if verify_keyboard_target(Some(target.0), None)? != target {
                return Err("FOCUS_NOT_CONFIRMED: O processo da janela de destino mudou.".into());
            }
            s.check_input_rate()?;
            let stamp = s.selected_monitor.clone().ok_or("Nenhum monitor autorizado selecionado.")?;
            let lease = s.lease.clone().ok_or("Lease nativa de controle indisponível.")?;
            if s.device.is_none() {
                s.device = Some(NativeDevice::open(stamp, true)?);
            }
            lease.refresh_guard(true);
            lease.fresh_pong();
            let dev = s.device.as_mut().unwrap();
            let result = lease.with_io(true, |permit| {
                if epoch.is_some() && crate::mcp_hotkeys::physical_input_epoch() != epoch {
                    return Err("HUMAN_INPUT_DETECTED: Houve entrada física local durante a sequência.".into());
                }
                dev.press_key_for_window(permit, target, key, &modifiers)
            });
            if result.is_err() {
                let _ = dev.release();
            }
            result
        }) {
            let message = if keys.len() == 1 {
                error
            } else {
                format!("{error} Sequência interrompida após {sent} de {} teclas. Confira a tela antes de repetir.", keys.len())
            };
            return Err(KeyboardFailure { message, keys_sent: sent });
        }
    }
    Ok(json!({ "ok": true, "key": keys[0], "keysSent": keys.len(), "eventSent": true, "effectVerified": false }))
}

fn key_sequence(args: &PressKeyArgs) -> Result<Vec<&str>, String> {
    if args.then.len() >= MAX_KEY_SEQUENCE {
        return Err(format!("Envie até {MAX_KEY_SEQUENCE} teclas em uma chamada."));
    }
    std::iter::once(args.key.as_str()).chain(args.then.iter().map(String::as_str))
        .map(|key| validate_key(key, args)).collect()
}

fn validate_key<'a>(key: &'a str, args: &PressKeyArgs) -> Result<&'a str, String> {
    let key = if key == " " { " " } else { key.trim() };
    if key.is_empty() || key.len() > 32 {
        return Err("Nome de tecla inválido.".to_owned());
    }
    let lower = key.to_ascii_lowercase();
    if (args.ctrl && args.alt && matches!(lower.as_str(), "delete" | "del"))
        || (args.meta && lower == "l")
    {
        return Err("Combinação de teclas de sistema bloqueada por segurança.".to_owned());
    }
    Ok(key)
}

fn keyboard_stroke(key: &str, args: &PressKeyArgs, target: (isize, u32)) -> Result<(Key, Vec<Key>), String> {
    let lower = key.to_ascii_lowercase();
    let keypad = match lower.as_str() {
        "+" | "numpadadd" => Some(Key::Add),
        "-" | "numpadsubtract" => Some(Key::Subtract),
        "*" | "numpadmultiply" => Some(Key::Multiply),
        "/" | "numpaddivide" => Some(Key::Divide),
        _ => None,
    };
    let named_keypad = lower.starts_with("numpad");
    let shortcut = args.ctrl || args.alt || args.shift || args.meta;
    let (mapped, layout_mask) = match keypad.filter(|_| named_keypad || !shortcut) {
        Some(key) => (key, 0),
        None => match crate::input::keyboard::map_key_to_enigo(key, None) {
            Some(Key::Unicode(c)) if c.is_ascii_alphabetic() && (args.ctrl || args.alt || args.meta) =>
                (Key::Other(u32::from(c.to_ascii_uppercase())), 0),
            Some(Key::Unicode(c)) => map_layout_key(c, target)?,
            Some(key) => (key, 0),
            None => return Err("UNSUPPORTED_KEY: Use uma tecla nomeada ou remotedesk_type para texto Unicode.".into()),
        },
    };
    let alt_gr = layout_mask & 6 == 6;
    let keys = [
        (Key::Control, args.ctrl || (!alt_gr && layout_mask & 2 != 0)),
        (Key::Alt, args.alt || (!alt_gr && layout_mask & 4 != 0)),
        (Key::RMenu, alt_gr),
        (Key::Shift, args.shift || layout_mask & 1 != 0),
        (Key::Meta, args.meta),
    ];
    Ok((mapped, keys.into_iter().filter_map(|(key, pressed)| pressed.then_some(key)).collect()))
}

#[cfg(windows)]
fn map_layout_key(character: char, target: (isize, u32)) -> Result<(Key, u8), String> {
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{GetKeyboardLayout, VkKeyScanExW},
        WindowsAndMessaging::GetWindowThreadProcessId,
    };
    let mut pid = 0;
    let thread = unsafe { GetWindowThreadProcessId(target.0 as _, &mut pid) };
    if thread == 0 || pid != target.1 {
        return Err("FOCUS_NOT_CONFIRMED: O processo da janela de destino mudou.".into());
    }
    let layout = unsafe { GetKeyboardLayout(thread) };
    if character.len_utf16() == 1 && !character.is_control() && !layout.is_null() {
        if let Some(stroke) = decode_layout_key(unsafe { VkKeyScanExW(character as u16, layout) }) {
            return Ok(stroke);
        }
    }
    Err("UNSUPPORTED_KEY: O layout da janela não tem uma tecla para esse caractere. Use remotedesk_type para texto.".into())
}

#[cfg(windows)]
fn decode_layout_key(mapping: i16) -> Option<(Key, u8)> {
    let [vk, mask] = mapping.to_le_bytes();
    (mapping != -1 && vk != 0 && mask & !7 == 0).then_some((Key::Other(u32::from(vk)), mask))
}

#[cfg(not(windows))]
fn map_layout_key(_: char, _: (isize, u32)) -> Result<(Key, u8), String> {
    Err("Entrada nativa exige Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_call_can_plan_calculator_sequences_and_reject_unsafe_suffixes() {
        for (lhs, op, rhs) in [("8", "+", "2"), ("9", "-", "4"), ("6", "*", "7"), ("8", "/", "2")] {
            let args: PressKeyArgs = serde_json::from_value(json!({
                "key": "Escape", "then": [lhs, op, rhs, "Enter"], "hwnd": 123
            })).unwrap();
            assert_eq!(key_sequence(&args).unwrap(), vec!["Escape", lhs, op, rhs, "Enter"]);
        }
        let mut too_many: PressKeyArgs = serde_json::from_value(json!({
            "key": "A", "then": vec!["A"; MAX_KEY_SEQUENCE]
        })).unwrap();
        assert!(key_sequence(&too_many).is_err());
        too_many.then = vec!["Delete".into()];
        too_many.ctrl = true;
        too_many.alt = true;
        assert!(key_sequence(&too_many).is_err());
    }

    #[test]
    fn mcp_operator_keys_and_shortcuts_resolve_to_virtual_keys() {
        let mut args = PressKeyArgs { hwnd: None, key: String::new(), then: vec![], ctrl: false, alt: false, shift: false, meta: false };
        for (input, expected) in [("+", Key::Add), ("-", Key::Subtract), ("*", Key::Multiply), ("/", Key::Divide), ("Enter", Key::Return)] {
            assert_eq!(keyboard_stroke(input, &args, (0, 0)).unwrap(), (expected, vec![]));
        }
        args.ctrl = true;
        args.alt = true;
        args.shift = true;
        assert_eq!(keyboard_stroke("A", &args, (0, 0)).unwrap(),
            (Key::Other(u32::from(b'A')), vec![Key::Control, Key::Alt, Key::Shift]));
        assert!(keyboard_stroke("unsupported-key", &args, (0, 0)).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn windows_layout_masks_keep_virtual_key_and_required_modifiers() {
        assert_eq!(decode_layout_key(0x01bb), Some((Key::Other(0xbb), 1)));
        assert_eq!(decode_layout_key(0x0645), Some((Key::Other(0x45), 6)));
        assert_eq!(decode_layout_key(-1), None);
        assert_eq!(decode_layout_key(0x0845), None);
    }

    #[test]
    fn image_to_norm_rejects_out_of_bounds_and_maps_edges() {
        assert_eq!(image_to_norm(0.0, 0.0, 1280, 720).unwrap(), (0.0, 0.0));
        assert_eq!(image_to_norm(1279.0, 719.0, 1280, 720).unwrap(), (1.0, 1.0));
        assert!(image_to_norm(-1.0, 0.0, 1280, 720).is_err());
        assert!(image_to_norm(1280.0, 100.0, 1280, 720).is_err());
        assert!(image_to_norm(f64::NAN, 10.0, 1280, 720).is_err());
    }
}
