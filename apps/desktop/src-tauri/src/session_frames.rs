//! Bounded JPEG codec for authenticated session data; never reads a screen.
//! Invoke only AFTER authenticated decryption and current native session checks.
use crate::{capture::FrameEncoder, ipc::events::FramePayload};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    io::Cursor,
    time::{Duration, Instant},
};

pub const CHUNK: usize = 16 * 1024;
// Independent from CHUNK so transport tuning never widens the decode budget.
pub const MAX_BYTES: usize = 6 * 1024 * 256;
const MAX_ENCODED_CHUNK: usize = ((CHUNK + 2) / 3) * 4;
pub const MAX_PIXELS: u64 = 4096 * 2160;
const MAX_SAFE: u64 = 9_007_199_254_740_991;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fragment {
    #[serde(rename = "type")]
    pub message_type: String,
    pub seq: u64,
    pub frame_id: String,
    pub part: u16,
    pub parts: u16,
    pub display_id: u32,
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub timestamp: u64,
    pub data: String,
}
fn dimensions(width: u32, height: u32) -> Result<(), String> {
    if width == 0
        || height == 0
        || width > 8192
        || height > 8192
        || u64::from(width) * u64::from(height) > MAX_PIXELS
    {
        return Err("Dimensões excedem o limite local de decodificação.".into());
    }
    Ok(())
}
impl Fragment {
    fn bytes(&self) -> Result<Vec<u8>, String> {
        dimensions(self.width, self.height)?;
        if self.message_type != "frame"
            || self.format != "jpeg"
            || self.display_id > 65535
            || self.seq >= MAX_SAFE
            || self.timestamp > MAX_SAFE
            || self.parts == 0
            || self.parts > 256
            || self.part >= self.parts
            || self.frame_id.is_empty()
            || self.frame_id.len() > 64
            || !self
                .frame_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            || self.data.len() > MAX_ENCODED_CHUNK
        {
            return Err("Fragmento inválido.".into());
        }
        let bytes = STANDARD
            .decode(&self.data)
            .map_err(|_| "Base64 inválido.")?;
        if bytes.is_empty() || bytes.len() > CHUNK || STANDARD.encode(&bytes) != self.data {
            return Err("Fragmento vazio, não canônico ou excessivo.".into());
        }
        Ok(bytes)
    }
}

/// Uses the existing JPEG encoder with caller-supplied RGBA. Does not read a screen.
pub fn encode_rgba(
    encoder: &mut FrameEncoder,
    meta: Fragment,
    rgba: &[u8],
) -> Result<Vec<Fragment>, String> {
    encode_rgba_chunked(encoder, meta, rgba, CHUNK)
}
pub fn encode_rgba_chunked(
    encoder: &mut FrameEncoder,
    meta: Fragment,
    rgba: &[u8],
    chunk: usize,
) -> Result<Vec<Fragment>, String> {
    if !(512..=CHUNK).contains(&chunk) {
        return Err("Tamanho de fragmento inválido.".into());
    }
    dimensions(meta.width, meta.height)?;
    if rgba.len() as u64 != u64::from(meta.width) * u64::from(meta.height) * 4 {
        return Err("Buffer RGBA não corresponde às dimensões.".into());
    }
    let jpeg = encoder.encode_rgba(meta.width, meta.height, rgba)?;
    if jpeg.len() > MAX_BYTES {
        return Err("JPEG excede o limite local.".into());
    }
    let parts = jpeg.len().div_ceil(chunk);
    // Keep JPEG EOI together even if it crosses a chunk boundary.
    let size = if jpeg.len() % chunk == 1 {
        chunk - 1
    } else {
        chunk
    };
    let actual_parts = jpeg.len().div_ceil(size);
    if parts > 256 || actual_parts > 256 {
        return Err("Fragmentos excessivos.".into());
    }
    jpeg.chunks(size)
        .enumerate()
        .map(|(i, bytes)| {
            let mut f = meta.clone();
            f.seq = meta
                .seq
                .checked_add(i as u64)
                .ok_or("Sequência excessiva.")?;
            f.part = i as u16;
            f.parts = actual_parts as u16;
            f.data = STANDARD.encode(bytes);
            f.bytes()?;
            Ok(f)
        })
        .collect()
}

struct PartialFrame {
    first: Fragment,
    bytes: Vec<u8>,
    next: u16,
    deadline: Instant,
}
#[derive(Default)]
pub struct FrameAssembler {
    partial: Option<PartialFrame>,
    next_sequence: u64,
    closed: bool,
}
impl FrameAssembler {
    /// Any malformed/replayed data poisons this connection. Reconnect needs a new
    /// assembler AND new authenticated keys; reset is deliberately not exposed.
    pub fn push(&mut self, f: Fragment, now: Instant) -> Result<Option<FramePayload>, String> {
        if self.closed {
            return Err("Receptor encerrado.".into());
        }
        let result = self.push_inner(f, now);
        if result.is_err() {
            self.close();
        }
        result
    }
    pub fn close(&mut self) {
        self.closed = true;
        if let Some(mut frame) = self.partial.take() {
            zeroize::Zeroize::zeroize(&mut frame.bytes);
        }
    }
    fn push_inner(&mut self, f: Fragment, now: Instant) -> Result<Option<FramePayload>, String> {
        let bytes = f.bytes()?;
        if f.seq != self.next_sequence {
            return Err("Sequência repetida ou fora de ordem.".into());
        }
        if self.partial.is_none() {
            if f.part != 0 || !bytes.starts_with(&[255, 216]) {
                return Err("Início JPEG inválido.".into());
            }
            let mut first = f.clone();
            first.data.clear();
            self.partial = Some(PartialFrame {
                first,
                bytes: Vec::new(),
                next: 0,
                deadline: now + Duration::from_secs(2),
            });
        }
        let p = self.partial.as_mut().ok_or("Frame ausente.")?;
        let a = &p.first;
        if now >= p.deadline
            || f.part != p.next
            || f.parts != a.parts
            || f.frame_id != a.frame_id
            || f.display_id != a.display_id
            || f.width != a.width
            || f.height != a.height
            || f.timestamp != a.timestamp
            || p.bytes.len() + bytes.len() > MAX_BYTES
        {
            return Err("Frame incompleto, incompatível ou expirado.".into());
        }
        p.bytes.extend_from_slice(&bytes);
        p.next += 1;
        self.next_sequence += 1;
        if p.next != f.parts {
            return Ok(None);
        }
        if !p.bytes.ends_with(&[255, 217]) {
            return Err("Final JPEG inválido.".into());
        }
        let mut reader =
            image::ImageReader::with_format(Cursor::new(&p.bytes), image::ImageFormat::Jpeg);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(f.width);
        limits.max_image_height = Some(f.height);
        limits.max_alloc = Some(64 * 1024 * 1024);
        reader.limits(limits);
        let decoded = reader.decode().map_err(|_| "JPEG inválido ou excessivo.")?;
        if decoded.width() != f.width || decoded.height() != f.height {
            return Err("Dimensões JPEG divergentes.".into());
        }
        let payload = FramePayload {
            display_id: f.display_id,
            width: f.width,
            height: f.height,
            format: "jpeg".into(),
            timestamp: f.timestamp,
            data: STANDARD.encode(&p.bytes),
        };
        if let Some(mut done) = self.partial.take() {
            zeroize::Zeroize::zeroize(&mut done.bytes);
        }
        Ok(Some(payload))
    }
}
impl Drop for FrameAssembler {
    fn drop(&mut self) {
        self.close();
    }
}
