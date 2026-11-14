use super::*;
fn public(secret: [u8; 32]) -> String {
    let mut raw = vec![48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0];
    raw.extend_from_slice(
        &curve25519_dalek::montgomery::MontgomeryPoint::mul_base_clamped(secret).to_bytes(),
    );
    URL_SAFE_NO_PAD.encode(raw)
}
pub(super) fn context() -> Challenge {
    Challenge {
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        operator_public_key: public([1; 32]),
        agent_public_key: public([2; 32]),
        nonce: URL_SAFE_NO_PAD.encode([3; 32]),
    }
}
#[test]
fn cipher_interoperates_with_actual_node_helper_both_directions() {
    let c = context();
    let mut operator = Cipher::derive(&[1; 32], "operator", &c).unwrap();
    let packet = operator.seal(b"rust-synthetic-test-only").unwrap();
    let input = serde_json::json!({"context":c,"packet":packet});
    let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../packages/api/src/services/experimental-e2e.ts");
    let script = r#"import fs from 'node:fs';import{pathToFileURL}from'node:url';import{createPrivateKey}from'node:crypto';const {deriveExperimentalKeys,ExperimentalCipher}=await import(pathToFileURL(process.argv[1]));const x=JSON.parse(fs.readFileSync(0,'utf8'));const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b656e04220420','hex'),Buffer.alloc(32,2)]),format:'der',type:'pkcs8'});const cipher=new ExperimentalCipher(deriveExperimentalKeys(key,'agent',x.context),'agent');if(cipher.decrypt(x.packet).toString()!=='rust-synthetic-test-only')process.exit(3);process.stdout.write(JSON.stringify(cipher.encrypt(Buffer.from('node-synthetic-test-only'))));cipher.destroy();"#;
    let mut child = std::process::Command::new("node")
        .args([
            "--experimental-transform-types",
            "--input-type=module",
            "-e",
            script,
        ])
        .arg(file)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    use std::io::Write;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&input).unwrap())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let packet: Packet = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        operator.open(&packet).unwrap().as_slice(),
        b"node-synthetic-test-only"
    );
}
#[test]
fn cipher_rejects_replay_gap_tampering_reflection_and_wrong_session() {
    for mode in [
        "replay",
        "gap",
        "tag",
        "ciphertext",
        "reflection",
        "context",
    ] {
        let c = context();
        let mut sender = Cipher::derive(&[1; 32], "operator", &c).unwrap();
        let mut receiver = Cipher::derive(&[2; 32], "agent", &c).unwrap();
        let mut p = sender.seal(b"synthetic-only").unwrap();
        match mode {
            "replay" => {
                receiver.open(&p).unwrap();
            }
            "gap" => p.seq = 1,
            "tag" => p.tag = URL_SAFE_NO_PAD.encode([0; 16]),
            "ciphertext" => p.ciphertext = URL_SAFE_NO_PAD.encode(b"modified-test"),
            "reflection" => receiver = Cipher::derive(&[1; 32], "operator", &c).unwrap(),
            _ => {
                let mut wrong = c.clone();
                wrong.request_id = "another".into();
                receiver = Cipher::derive(&[2; 32], "agent", &wrong).unwrap()
            }
        }
        assert!(receiver.open(&p).is_err(), "must reject {mode}");
        assert!(receiver.closed);
        assert!(receiver.send.iter().all(|b| *b == 0));
    }
}
#[test]
fn cipher_never_resets_counter_and_closes_on_exhaustion() {
    let c = context();
    let mut cipher = Cipher::derive(&[1; 32], "operator", &c).unwrap();
    cipher.send_seq = 9_007_199_254_740_991;
    assert!(cipher.seal(b"test").is_err());
    assert!(cipher.closed);
    assert!(Cipher::derive(&[5; 32], "operator", &c).is_err());
}
#[test]
fn cipher_accepts_the_bounded_media_payload_and_rejects_one_byte_more() {
    let c = context();
    let mut sender = Cipher::derive(&[1; 32], "operator", &c).unwrap();
    let mut receiver = Cipher::derive(&[2; 32], "agent", &c).unwrap();
    let payload = vec![7; MAX_PLAINTEXT];
    let packet = sender.seal(&payload).unwrap();
    assert_eq!(receiver.open(&packet).unwrap().as_slice(), payload);
    assert!(sender.seal(&vec![0; MAX_PLAINTEXT + 1]).is_err());
}
