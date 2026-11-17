//! Private key material never crosses IPC. DPAPI is scoped to the current user.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ed25519_dalek::{pkcs8::EncodePublicKey, Signer, SigningKey};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::Path,
};
use zeroize::Zeroizing;

#[cfg(windows)]
pub(crate) fn dpapi(
    data: &[u8],
    context: &[u8],
    encrypt: bool,
) -> Result<Zeroizing<Vec<u8>>, String> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let entropy = CRYPT_INTEGER_BLOB {
        cbData: context.len() as u32,
        pbData: context.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // Windows allocates the result. Copy, wipe plaintext and release with LocalFree.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                std::ptr::null(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("Não foi possível proteger ou abrir a identidade Windows.".into());
        }
        let result = Zeroizing::new(
            std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec(),
        );
        if !encrypt {
            for i in 0..output.cbData as usize {
                std::ptr::write_volatile(output.pbData.add(i), 0);
            }
        }
        LocalFree(output.pbData as *mut _);
        Ok(result)
    }
}

#[cfg(not(windows))]
pub(crate) fn dpapi(_: &[u8], _: &[u8], _: bool) -> Result<Zeroizing<Vec<u8>>, String> {
    Err("Identidade protegida disponível somente no Windows.".into())
}

pub(crate) fn has_key(directory: &Path, origin: &str) -> Result<bool, String> {
    let context = format!("remotedesk-agent-key:v1:{origin}");
    let path = directory.join(format!("{:x}.dpapi", Sha256::digest(context.as_bytes())));
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() && metadata.len() > 0 && metadata.len() <= 16384 => {
            Ok(true)
        }
        Ok(_) => Err("Armazenamento da identidade inválido; chave não substituída.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err("Armazenamento da identidade indisponível.".into()),
    }
}

pub fn load_key(directory: &Path, origin: &str, create: bool) -> Result<SigningKey, String> {
    let context = format!("remotedesk-agent-key:v1:{origin}");
    let name = format!("{:x}.dpapi", Sha256::digest(context.as_bytes()));
    let path = directory.join(name);
    if create && !path.exists() {
        fs::create_dir_all(directory)
            .map_err(|_| "Não foi possível preparar o armazenamento da identidade.")?;
        let key = SigningKey::generate(&mut OsRng);
        let seed = Zeroizing::new(key.to_bytes());
        let encrypted = dpapi(seed.as_ref(), context.as_bytes(), true)?;
        publish_key(directory, &path, &encrypted)?;
    }
    let metadata = fs::symlink_metadata(&path)
        .map_err(|_| "Identidade local não encontrada. Aceite um convite primeiro.")?;
    if !metadata.is_file() || metadata.len() > 16384 {
        return Err("Armazenamento da identidade inválido; chave não substituída.".into());
    }
    let file = File::open(path).map_err(|_| "Não foi possível abrir a identidade.")?;
    let mut encrypted = Vec::new();
    file.take(16385)
        .read_to_end(&mut encrypted)
        .map_err(|_| "Não foi possível ler a identidade completa.")?;
    if encrypted.is_empty() || encrypted.len() > 16384 {
        return Err("Identidade inválida; chave não substituída.".into());
    }
    let seed = dpapi(&encrypted, context.as_bytes(), false)?;
    let mut bytes = Zeroizing::new([0u8; 32]);
    if seed.len() != bytes.len() {
        return Err("Identidade inválida; chave não substituída.".into());
    }
    bytes.copy_from_slice(&seed);
    Ok(SigningKey::from_bytes(&bytes))
}

// The final name is published only after the complete ciphertext has been synced.
// persist_noclobber never replaces another process's winning identity.
pub(crate) fn publish_key(directory: &Path, path: &Path, encrypted: &[u8]) -> Result<(), String> {
    let mut temporary = tempfile::NamedTempFile::new_in(directory)
        .map_err(|_| "Não foi possível preparar a gravação da identidade.")?;
    temporary
        .write_all(encrypted)
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|_| "Falha ao gravar identidade; nenhuma prova foi enviada.")?;
    match temporary.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(_) => Err("Não foi possível publicar a identidade completa.".into()),
    }
}

pub fn fingerprint(key: &SigningKey) -> Result<String, String> {
    let der = key
        .verifying_key()
        .to_public_key_der()
        .map_err(|_| "Chave pública inválida.")?;
    Ok(format!("{:x}", Sha256::digest(der.as_bytes())))
}

pub fn public_key(key: &SigningKey) -> Result<String, String> {
    let der = key
        .verifying_key()
        .to_public_key_der()
        .map_err(|_| "Chave pública inválida.")?;
    Ok(URL_SAFE_NO_PAD.encode(der.as_bytes()))
}

pub fn sign(key: &SigningKey, message: &str) -> String {
    URL_SAFE_NO_PAD.encode(key.sign(message.as_bytes()).to_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{pkcs8::DecodePublicKey, Signature, Verifier, VerifyingKey};

    #[test]
    fn proof_matches_spki_and_base64url_contract() {
        // Cross-checked with Node.js crypto over SPKI DER for a fixed test seed.
        assert_eq!(
            fingerprint(&SigningKey::from_bytes(&[1; 32])).unwrap(),
            "fd110d301d2f077de1414b8f99f441b1403fab207b2052fbd2c065e4ee8e7dc2"
        );
        let key = SigningKey::generate(&mut OsRng);
        let public = public_key(&key).unwrap();
        assert_eq!(public.len(), 59);
        let message = format!("remotedesk-pair:v1:invitation:token:{public}");
        let proof = sign(&key, &message);
        assert_eq!(proof.len(), 86);
        let verifier =
            VerifyingKey::from_public_key_der(&URL_SAFE_NO_PAD.decode(public).unwrap()).unwrap();
        let signature = Signature::from_slice(&URL_SAFE_NO_PAD.decode(proof).unwrap()).unwrap();
        assert!(verifier.verify(message.as_bytes(), &signature).is_ok());
        assert!(verifier.verify(b"different challenge", &signature).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn concurrent_initialization_publishes_one_complete_identity() {
        let directory = tempfile::tempdir().unwrap();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(12));
        let workers: Vec<_> = (0..12)
            .map(|_| {
                let barrier = barrier.clone();
                let root = directory.path().to_path_buf();
                std::thread::spawn(move || {
                    barrier.wait();
                    fingerprint(&load_key(&root, "https://concurrent.test", true).unwrap()).unwrap()
                })
            })
            .collect();
        let fingerprints: Vec<_> = workers.into_iter().map(|w| w.join().unwrap()).collect();
        assert!(fingerprints.iter().all(|value| value == &fingerprints[0]));
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_roundtrip_context_binding_and_persistence() {
        let root = std::env::temp_dir().join(format!(
            "remotedesk-key-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let first = load_key(&root, "https://test.invalid", true).unwrap();
        let second = load_key(&root, "https://test.invalid", false).unwrap();
        assert_eq!(public_key(&first).unwrap(), public_key(&second).unwrap());
        let encrypted = dpapi(&[42; 32], b"origin-a", true).unwrap();
        assert_ne!(encrypted.as_slice(), &[42; 32]);
        assert_eq!(
            dpapi(&encrypted, b"origin-a", false).unwrap().as_slice(),
            &[42; 32]
        );
        assert!(dpapi(&encrypted, b"origin-b", false).is_err());
        let file = fs::read_dir(&root).unwrap().next().unwrap().unwrap().path();
        fs::write(&file, b"corrupted-test-data").unwrap();
        assert!(load_key(&root, "https://test.invalid", true).is_err());
        assert_eq!(fs::read(file).unwrap(), b"corrupted-test-data");
        fs::remove_dir_all(root).unwrap();
    }
}
