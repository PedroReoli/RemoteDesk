use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::ColorType;
use std::io::Cursor;

/// Codificador de frames com reaproveitamento de buffers (JPEG e RGB scratchpad)
/// para garantir zero alocações na heap durante o streaming de alta taxa de quadros.
pub struct FrameEncoder {
    buffer: Vec<u8>,
    rgb_scratch: Vec<u8>,
    quality: u8,
}

impl FrameEncoder {
    /// Cria um novo codificador com buffers pré-alocados para evitar churn de heap.
    pub fn new(quality: u8) -> Self {
        Self {
            buffer: Vec::with_capacity(256 * 1024),
            rgb_scratch: Vec::with_capacity(1920 * 1080 * 3),
            quality: quality.clamp(1, 100),
        }
    }

    /// Altera a qualidade de compressão JPEG (1 a 100).
    pub fn set_quality(&mut self, quality: u8) {
        self.quality = quality.clamp(1, 100);
    }

    /// Obtém a qualidade de compressão atual.
    pub fn quality(&self) -> u8 {
        self.quality
    }

    /// Retorna a capacidade atual do buffer JPEG de saída reciclado (em bytes).
    pub fn buffer_capacity(&self) -> usize {
        self.buffer.capacity()
    }

    /// Retorna a capacidade do buffer temporário RGB (em bytes).
    pub fn scratch_capacity(&self) -> usize {
        self.rgb_scratch.capacity()
    }

    /// Converte dados brutos RGBA em RGB descartando o canal Alfa e aproveitando o scratchpad reciclado.
    fn prepare_rgb_buffer(
        &mut self,
        width: u32,
        height: u32,
        rgba_data: &[u8],
    ) -> Result<(), String> {
        let num_pixels = (width as usize)
            .checked_mul(height as usize)
            .ok_or_else(|| "Overflow no cálculo de pixels do frame".to_string())?;

        let expected_rgba_len = num_pixels
            .checked_mul(4)
            .ok_or_else(|| "Overflow no cálculo de bytes RGBA".to_string())?;

        if rgba_data.len() < expected_rgba_len {
            return Err(format!(
                "Tamanho do buffer RGBA insuficiente: esperado pelo menos {} bytes, recebido {}",
                expected_rgba_len,
                rgba_data.len()
            ));
        }

        let rgb_len = num_pixels * 3;
        if self.rgb_scratch.len() != rgb_len {
            self.rgb_scratch.resize(rgb_len, 0);
        }

        let mut dst = 0;
        for chunk in rgba_data[..expected_rgba_len].as_chunks::<4>().0 {
            self.rgb_scratch[dst] = chunk[0]; // R
            self.rgb_scratch[dst + 1] = chunk[1]; // G
            self.rgb_scratch[dst + 2] = chunk[2]; // B
            dst += 3;
        }

        Ok(())
    }

    /// Codifica os pixels RGBA brutos em JPEG (convertendo para RGB8), reutilizando a memória alocada.
    pub fn encode_rgba(
        &mut self,
        width: u32,
        height: u32,
        rgba_data: &[u8],
    ) -> Result<&[u8], String> {
        if width == 0 || height == 0 {
            return Err(
                "Dimensões do frame inválidas: largura e altura devem ser maiores que zero".into(),
            );
        }

        // Converte RGBA para RGB no scratchpad reciclado
        self.prepare_rgb_buffer(width, height, rgba_data)?;

        // Limpa o buffer de saída preservando a memória já alocada
        self.buffer.clear();

        let mut cursor = Cursor::new(&mut self.buffer);
        let mut encoder = JpegEncoder::new_with_quality(&mut cursor, self.quality);

        encoder
            .encode(&self.rgb_scratch, width, height, ColorType::Rgb8.into())
            .map_err(|e| format!("Falha na compressão JPEG do frame: {}", e))?;

        Ok(&self.buffer)
    }

    /// Codifica os pixels RGBA e retorna a string codificada em Base64 para envio via Tauri IPC.
    pub fn encode_to_base64(
        &mut self,
        width: u32,
        height: u32,
        rgba_data: &[u8],
    ) -> Result<String, String> {
        self.encode_rgba(width, height, rgba_data)?;
        Ok(BASE64_STANDARD.encode(&self.buffer))
    }
}

impl Default for FrameEncoder {
    fn default() -> Self {
        Self::new(75)
    }
}
impl Drop for FrameEncoder {
    fn drop(&mut self) {
        zeroize::Zeroize::zeroize(&mut self.buffer);
        zeroize::Zeroize::zeroize(&mut self.rgb_scratch);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_jpeg_encoding_and_buffer_recycling() {
        let mut encoder = FrameEncoder::new(80);
        let initial_capacity = encoder.buffer_capacity();
        assert!(initial_capacity >= 256 * 1024);

        // Frame 1: 100x100 vermelho sólido
        let width = 100;
        let height = 100;
        let mut rgba1 = vec![0u8; (width * height * 4) as usize];
        for chunk in rgba1.as_chunks_mut::<4>().0 {
            chunk[0] = 255; // R
            chunk[1] = 0; // G
            chunk[2] = 0; // B
            chunk[3] = 255; // A
        }

        let bytes1 = encoder
            .encode_rgba(width, height, &rgba1)
            .expect("encode frame 1");
        assert!(!bytes1.is_empty());
        // Assinatura mágica do JPEG: FF D8 FF
        assert_eq!(bytes1[0], 0xFF);
        assert_eq!(bytes1[1], 0xD8);
        assert_eq!(bytes1[2], 0xFF);

        let cap_after_frame1 = encoder.buffer_capacity();
        assert!(cap_after_frame1 >= initial_capacity);

        // Frame 2: 100x100 azul sólido (reaproveitando o mesmo encoder)
        let mut rgba2 = vec![0u8; (width * height * 4) as usize];
        for chunk in rgba2.as_chunks_mut::<4>().0 {
            chunk[0] = 0; // R
            chunk[1] = 0; // G
            chunk[2] = 255; // B
            chunk[3] = 255; // A
        }

        let bytes2 = encoder
            .encode_rgba(width, height, &rgba2)
            .expect("encode frame 2");
        assert!(!bytes2.is_empty());
        assert_eq!(bytes2[0], 0xFF);
        assert_eq!(bytes2[1], 0xD8);

        // Capacidade deve permanecer estável sem realocações
        assert_eq!(encoder.buffer_capacity(), cap_after_frame1);
    }

    #[test]
    fn test_encode_to_base64() {
        let mut encoder = FrameEncoder::new(70);
        let width = 10;
        let height = 10;
        let rgba = vec![128u8; (width * height * 4) as usize];

        let b64 = encoder
            .encode_to_base64(width, height, &rgba)
            .expect("encode base64");
        assert!(!b64.is_empty());

        let decoded = BASE64_STANDARD.decode(&b64).expect("decode base64");
        assert_eq!(decoded[0], 0xFF);
        assert_eq!(decoded[1], 0xD8);
    }

    #[test]
    fn test_invalid_dimensions() {
        let mut encoder = FrameEncoder::default();
        let err = encoder.encode_rgba(0, 100, &[]).unwrap_err();
        assert!(err.contains("inválidas"));

        let err2 = encoder.encode_rgba(10, 10, &[1, 2, 3]).unwrap_err();
        assert!(err2.contains("insuficiente"));
    }
}
