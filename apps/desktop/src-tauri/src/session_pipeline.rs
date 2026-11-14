//! Production gate for future screen/input integration. No renderer flag, feature
//! flag or environment variable can claim cryptographic readiness.
pub(crate) fn require_available() -> Result<(), String> {
    Err("Captura e entrada bloqueadas: monitor consentido e autorização no ciclo de execução nativo ainda não comprovados no aplicativo instalado.".into())
}

#[cfg(test)]
#[path = "session_pipeline_tests.rs"]
mod tests;
