//! X25519/HKDF/AES-256-GCM, interoperable with experimental-e2e.ts.
use crate::mutual_handshake::Challenge;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::{aead, hkdf};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::{Zeroize, Zeroizing};

pub const MAX_PLAINTEXT: usize = 24 * 1024;
const MAX_CIPHERTEXT_BASE64: usize = MAX_PLAINTEXT.div_ceil(3) * 4;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Packet {
    pub seq: u64,
    pub ciphertext: String,
    pub tag: String,
}
pub struct Cipher {
    send: Zeroizing<[u8; 32]>,
    receive: Zeroizing<[u8; 32]>,
    hash: [u8; 32],
    role: u8,
    send_seq: u64,
    receive_seq: u64,
    closed: bool,
}
struct KeyLength;
impl hkdf::KeyType for KeyLength {
    fn len(&self) -> usize {
        64
    }
}
fn decode(value: &str, size: Option<usize>) -> Result<Vec<u8>, String> {
    let raw = URL_SAFE_NO_PAD
        .decode(value)
        .map_err(|_| "Pacote cifrado inválido.")?;
    if size.is_some_and(|n| raw.len() != n) || URL_SAFE_NO_PAD.encode(&raw) != value {
        return Err("Pacote cifrado não canônico.".into());
    }
    Ok(raw)
}
impl Cipher {
    pub fn derive(secret: &[u8; 32], role: &str, c: &Challenge) -> Result<Self, String> {
        if !matches!(role, "operator" | "agent")
            || c.operator_public_key == c.agent_public_key
            || [&c.request_id, &c.operator_id, &c.device_id]
                .iter()
                .any(|s| s.is_empty())
        {
            return Err("Papel criptográfico inválido.".into());
        }
        let local = decode(
            if role == "operator" {
                &c.operator_public_key
            } else {
                &c.agent_public_key
            },
            Some(44),
        )?;
        if local[..12] != [48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0]
            || local[12..]
                != curve25519_dalek::montgomery::MontgomeryPoint::mul_base_clamped(*secret)
                    .to_bytes()
        {
            return Err("Segredo X25519 fora do contexto local.".into());
        }
        let peer = decode(
            if role == "operator" {
                &c.agent_public_key
            } else {
                &c.operator_public_key
            },
            Some(44),
        )?;
        if peer[..12] != [48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0] {
            return Err("X25519 SPKI inválido.".into());
        }
        let mut point = [0; 32];
        point.copy_from_slice(&peer[12..]);
        let shared = Zeroizing::new(
            curve25519_dalek::montgomery::MontgomeryPoint(point)
                .mul_clamped(*secret)
                .to_bytes(),
        );
        if shared.iter().all(|b| *b == 0) {
            return Err("Chave não contributiva.".into());
        }
        let hash: [u8; 32] = Sha256::digest(
            serde_json::json!([
                "remotedesk-e2e:v1",
                c.request_id,
                c.operator_id,
                c.device_id,
                c.operator_public_key,
                c.agent_public_key
            ])
            .to_string()
            .as_bytes(),
        )
        .into();
        let prk = hkdf::Salt::new(hkdf::HKDF_SHA256, &hash).extract(shared.as_ref());
        let info = [b"remotedesk-e2e-keys:v1".as_slice()];
        let mut material = Zeroizing::new([0; 64]);
        prk.expand(&info, KeyLength)
            .map_err(|_| "Falha na derivação HKDF.")?
            .fill(material.as_mut())
            .map_err(|_| "Falha na derivação HKDF.")?;
        let mut op = [0; 32];
        op.copy_from_slice(&material[..32]);
        let mut agent = [0; 32];
        agent.copy_from_slice(&material[32..]);
        let (send, receive) = if role == "operator" {
            (op, agent)
        } else {
            (agent, op)
        };
        op.zeroize();
        agent.zeroize();
        Ok(Self {
            send: Zeroizing::new(send),
            receive: Zeroizing::new(receive),
            hash,
            role: u8::from(role == "agent"),
            send_seq: 0,
            receive_seq: 0,
            closed: false,
        })
    }
    fn aad(&self, seq: u64, direction: u8) -> Vec<u8> {
        let mut aad = self.hash.to_vec();
        aad.push(direction);
        aad.extend_from_slice(&seq.to_be_bytes());
        aad
    }
    fn nonce(seq: u64) -> aead::Nonce {
        let mut bytes = [0; 12];
        bytes[4..].copy_from_slice(&seq.to_be_bytes());
        aead::Nonce::assume_unique_for_key(bytes)
    }
    fn key(bytes: &[u8; 32]) -> Result<aead::LessSafeKey, String> {
        Ok(aead::LessSafeKey::new(
            aead::UnboundKey::new(&aead::AES_256_GCM, bytes).map_err(|_| "Chave AES inválida.")?,
        ))
    }
    pub fn seal(&mut self, plain: &[u8]) -> Result<Packet, String> {
        if self.closed
            || plain.is_empty()
            || plain.len() > MAX_PLAINTEXT
            || self.send_seq >= 9_007_199_254_740_991
        {
            self.close();
            return Err("Cifra encerrada ou limite excedido.".into());
        }
        let seq = self.send_seq;
        let mut bytes = Zeroizing::new(plain.to_vec());
        let tag = Self::key(&self.send)?
            .seal_in_place_separate_tag(
                Self::nonce(seq),
                aead::Aad::from(self.aad(seq, self.role)),
                bytes.as_mut(),
            )
            .map_err(|_| "Falha na cifra.")?;
        self.send_seq += 1;
        Ok(Packet {
            seq,
            ciphertext: URL_SAFE_NO_PAD.encode(bytes.as_slice()),
            tag: URL_SAFE_NO_PAD.encode(tag.as_ref()),
        })
    }
    pub fn open(&mut self, p: &Packet) -> Result<Zeroizing<Vec<u8>>, String> {
        let result = self.open_inner(p);
        if result.is_err() {
            self.close()
        }
        result
    }
    fn open_inner(&mut self, p: &Packet) -> Result<Zeroizing<Vec<u8>>, String> {
        if self.closed
            || p.seq != self.receive_seq
            || p.seq >= 9_007_199_254_740_991
            || p.ciphertext.len() > MAX_CIPHERTEXT_BASE64
            || p.tag.len() != 22
        {
            return Err("Replay, lacuna ou pacote excessivo.".into());
        }
        let mut bytes = Zeroizing::new(decode(&p.ciphertext, None)?);
        let tag = decode(&p.tag, Some(16))?;
        if bytes.is_empty() || bytes.len() > MAX_PLAINTEXT {
            return Err("Payload cifrado inválido.".into());
        }
        bytes.extend_from_slice(&tag);
        let n = Self::key(&self.receive)?
            .open_in_place(
                Self::nonce(p.seq),
                aead::Aad::from(self.aad(p.seq, 1 - self.role)),
                &mut bytes,
            )
            .map_err(|_| "Autenticação AES-GCM recusada.")?
            .len();
        bytes.truncate(n);
        self.receive_seq += 1;
        Ok(bytes)
    }
    pub fn close(&mut self) {
        self.closed = true;
        self.send.zeroize();
        self.receive.zeroize();
        self.hash.zeroize()
    }
}
impl Drop for Cipher {
    fn drop(&mut self) {
        self.close()
    }
}
#[cfg(test)]
#[path = "session_cipher_tests.rs"]
mod tests;
