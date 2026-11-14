//! Independent peer proof carried over existing ICE signaling. No data-plane gate.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ed25519_dalek::{pkcs8::DecodePublicKey, Signature, SigningKey, VerifyingKey};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Challenge {
    pub request_id: String,
    pub operator_id: String,
    pub device_id: String,
    pub operator_public_key: String,
    pub agent_public_key: String,
    pub nonce: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pair() -> (Handshake, Handshake, Challenge) {
        let op = SigningKey::from_bytes(&[31; 32]);
        let agent = SigningKey::from_bytes(&[32; 32]);
        let op_pub = crate::agent_identity::public_key(&op).unwrap();
        let agent_pub = crate::agent_identity::public_key(&agent).unwrap();
        let o =
            Handshake::new("operator", "request", "operator", "device", op, &agent_pub).unwrap();
        let a = Handshake::new("agent", "request", "operator", "device", agent, &op_pub).unwrap();
        let c = Challenge {
            request_id: "request".into(),
            operator_id: "operator".into(),
            device_id: "device".into(),
            operator_public_key: o.public.clone(),
            agent_public_key: a.public.clone(),
            nonce: URL_SAFE_NO_PAD.encode([3; 32]),
        };
        (o, a, c)
    }
    #[test]
    fn mutual_handshake_never_accepts_relay_confirmation_without_peer_signature() {
        let (mut op, mut agent, c) = pair();
        op.challenge(c.clone()).unwrap();
        let messages = agent.challenge(c.clone()).unwrap();
        op.relay_verified().unwrap();
        assert!(!op.verified());
        let payload: serde_json::Value = serde_json::from_str(&messages[1]).unwrap();
        op.peer_proof(payload["payload"].as_str().unwrap()).unwrap();
        assert!(op.verified());
        assert!(op.peer_proof(payload["payload"].as_str().unwrap()).is_err());
        assert!(op.challenge(c).is_err());
    }
    #[test]
    fn mutual_handshake_rejects_old_connection_proof_even_if_nonce_is_reused() {
        let (_, mut old_agent, c) = pair();
        let proof = old_agent.challenge(c).unwrap();
        let old: serde_json::Value = serde_json::from_str(&proof[1]).unwrap();
        let (mut fresh, _, fresh_c) = pair();
        fresh.challenge(fresh_c).unwrap();
        assert!(fresh.peer_proof(old["payload"].as_str().unwrap()).is_err());
        assert!(!fresh.verified());
    }
    #[test]
    fn mutual_handshake_checks_binding_ids_nonce_and_own_ephemeral_key_before_signing() {
        for mode in [
            "request",
            "operator",
            "device",
            "nonce",
            "own-key",
            "low-order",
        ] {
            let (mut op, _, mut c) = pair();
            match mode {
                "request" => c.request_id = "other".into(),
                "operator" => c.operator_id = "other".into(),
                "device" => c.device_id = "other".into(),
                "nonce" => c.nonce = "invalid".into(),
                "own-key" => c.operator_public_key = c.agent_public_key.clone(),
                _ => {
                    let mut raw = vec![48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0];
                    raw.extend_from_slice(&[0; 32]);
                    c.agent_public_key = URL_SAFE_NO_PAD.encode(raw);
                }
            }
            assert!(op.challenge(c).is_err(), "must reject {mode}");
        }
    }
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PeerProof {
    #[serde(rename = "type")]
    kind: String,
    role: String,
    challenge: Challenge,
    signature: String,
}
pub struct Handshake {
    role: String,
    request: String,
    operator: String,
    device: String,
    identity: SigningKey,
    peer: VerifyingKey,
    _ephemeral: Zeroizing<[u8; 32]>,
    public: String,
    challenge: Option<Challenge>,
    peer_verified: bool,
    relay_verified: bool,
    cipher_taken: bool,
}
fn canonical(value: &str, size: usize) -> Result<Vec<u8>, String> {
    let raw = URL_SAFE_NO_PAD
        .decode(value)
        .map_err(|_| "Prova base64url inválida.")?;
    if raw.len() != size || URL_SAFE_NO_PAD.encode(&raw) != value {
        return Err("Prova não canônica.".into());
    }
    Ok(raw)
}
pub fn trusted_peer(public: &str) -> Result<VerifyingKey, String> {
    VerifyingKey::from_public_key_der(&canonical(public, 44)?)
        .map_err(|_| "Chave de identidade remota não é Ed25519 SPKI.".into())
}
fn ephemeral(public: &str) -> Result<(), String> {
    let raw = canonical(public, 44)?;
    // RFC 8410 X25519 SPKI, fixed 12-byte header. Reject alternate algorithms.
    if raw[..12] != [48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0] {
        return Err("Chave efêmera não é X25519 SPKI.".into());
    }
    Ok(())
}
pub fn transcript(role: &str, c: &Challenge) -> String {
    serde_json::json!([
        "remotedesk-mutual-proof:v1",
        role,
        c.request_id,
        c.operator_id,
        c.device_id,
        c.operator_public_key,
        c.agent_public_key,
        c.nonce
    ])
    .to_string()
}
impl Handshake {
    pub fn new(
        role: &str,
        request: &str,
        operator: &str,
        device: &str,
        identity: SigningKey,
        pinned_peer: &str,
    ) -> Result<Self, String> {
        if !matches!(role, "agent" | "operator")
            || [request, operator, device]
                .iter()
                .any(|s| s.is_empty() || s.len() > 128)
        {
            return Err("Vínculo de handshake inválido.".into());
        }
        let peer = trusted_peer(pinned_peer)?;
        if peer == identity.verifying_key() {
            return Err("As identidades devem ser distintas.".into());
        }
        let mut secret = Zeroizing::new([0; 32]);
        OsRng.fill_bytes(secret.as_mut());
        let point = curve25519_dalek::montgomery::MontgomeryPoint::mul_base_clamped(*secret);
        let mut der = vec![48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0];
        der.extend_from_slice(&point.to_bytes());
        Ok(Self {
            role: role.into(),
            request: request.into(),
            operator: operator.into(),
            device: device.into(),
            identity,
            peer,
            _ephemeral: secret,
            public: URL_SAFE_NO_PAD.encode(der),
            challenge: None,
            peer_verified: false,
            relay_verified: false,
            cipher_taken: false,
        })
    }
    pub fn key_message(&self) -> String {
        serde_json::json!({"type":"handshake-key","key":self.public}).to_string()
    }
    pub fn challenge(&mut self, c: Challenge) -> Result<[String; 2], String> {
        if self.challenge.is_some()
            || c.request_id != self.request
            || c.operator_id != self.operator
            || c.device_id != self.device
            || c.operator_public_key == c.agent_public_key
        {
            return Err("Challenge repetido ou substituído.".into());
        }
        ephemeral(&c.operator_public_key)?;
        ephemeral(&c.agent_public_key)?;
        canonical(&c.nonce, 32)?;
        let local = if self.role == "operator" {
            &c.operator_public_key
        } else {
            &c.agent_public_key
        };
        if local != &self.public {
            return Err("Relay substituiu a chave efêmera local.".into());
        }
        let remote = if self.role == "operator" {
            &c.agent_public_key
        } else {
            &c.operator_public_key
        };
        let remote_raw = canonical(remote, 44)?;
        let mut bytes = [0; 32];
        bytes.copy_from_slice(&remote_raw[12..]);
        let shared = Zeroizing::new(
            curve25519_dalek::montgomery::MontgomeryPoint(bytes)
                .mul_clamped(*self._ephemeral)
                .to_bytes(),
        );
        if shared.iter().all(|b| *b == 0) {
            return Err("Chave efêmera remota não contributiva.".into());
        }
        let signature = crate::agent_identity::sign(&self.identity, &transcript(&self.role, &c));
        let proof = PeerProof {
            kind: "remotedesk-peer-proof:v1".into(),
            role: self.role.clone(),
            challenge: c.clone(),
            signature: signature.clone(),
        };
        self.challenge = Some(c);
        Ok([serde_json::json!({"type":"handshake-proof","signature":signature}).to_string(),serde_json::json!({"type":"signal","kind":"ice","payload":serde_json::to_string(&proof).map_err(|_|"Falha ao preparar prova.")?}).to_string()])
    }
    pub fn peer_proof(&mut self, payload: &str) -> Result<(), String> {
        if payload.len() > 4096 || self.peer_verified {
            return Err("Prova remota repetida ou excessiva.".into());
        }
        let proof: PeerProof =
            serde_json::from_str(payload).map_err(|_| "Prova remota incompatível.")?;
        if proof.kind != "remotedesk-peer-proof:v1"
            || proof.role == self.role
            || !matches!(proof.role.as_str(), "agent" | "operator")
            || self.challenge.as_ref() != Some(&proof.challenge)
        {
            return Err("Prova remota fora do vínculo local.".into());
        }
        let signature = Signature::from_slice(&canonical(&proof.signature, 64)?)
            .map_err(|_| "Assinatura remota inválida.")?;
        self.peer
            .verify_strict(
                transcript(&proof.role, &proof.challenge).as_bytes(),
                &signature,
            )
            .map_err(|_| "Identidade ou assinatura remota não confere com a chave fixada.")?;
        self.peer_verified = true;
        Ok(())
    }
    pub fn relay_verified(&mut self) -> Result<(), String> {
        if self.challenge.is_none() || self.relay_verified {
            return Err("Confirmação do relay inesperada.".into());
        }
        self.relay_verified = true;
        Ok(())
    }
    pub fn verified(&self) -> bool {
        self.peer_verified && self.relay_verified
    }
    pub fn take_session(
        &mut self,
        scope: &str,
    ) -> Result<crate::encrypted_session::EncryptedSession, String> {
        if !self.verified() || self.cipher_taken {
            return Err("Derivação sem handshake completo ou repetida.".into());
        }
        let c = self.challenge.as_ref().ok_or("Contexto ausente.")?;
        let cipher = crate::session_cipher::Cipher::derive(&self._ephemeral, &self.role, c)?;
        self.cipher_taken = true;
        use zeroize::Zeroize;
        self._ephemeral.zeroize();
        crate::encrypted_session::EncryptedSession::new(cipher, &self.role, scope, c)
    }
}
