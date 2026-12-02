use reqwest::Url;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

#[derive(Default)]
pub(crate) struct PendingInvite(Mutex<Option<String>>);

fn parse(url: &Url) -> Option<String> {
    if url.scheme() != "domus-remotedesk"
        || url.host_str() != Some("invite")
        || url.path() != "/"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.as_str().len() > 2048
    {
        return None;
    }
    let mut pairs = url.query_pairs();
    let (name, value) = pairs.next()?;
    if name != "link" || pairs.next().is_some() {
        return None;
    }
    let invite = Url::parse(&value).ok()?;
    let code = invite.fragment()?.as_bytes();
    if invite.scheme() != "https"
        || invite.path() != "/convite"
        || invite.query().is_some()
        || !invite.username().is_empty()
        || invite.password().is_some()
        || code.len() != 86
        || !code.starts_with(b"RD1.")
        || code[63] != b'.'
        || !code[4..63]
            .iter()
            .chain(&code[64..])
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return None;
    }
    Some(invite.to_string())
}

fn accept(app: &tauri::AppHandle, urls: Vec<Url>) {
    let Some(invite) = urls.iter().find_map(parse) else {
        return;
    };
    if let Ok(mut slot) = app.state::<PendingInvite>().0.lock() {
        *slot = Some(invite);
    } else {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = app.emit_to("main", "support:invite", ());
    }
}

pub(crate) fn install(app: &tauri::AppHandle) {
    let handle = app.clone();
    app.deep_link()
        .on_open_url(move |event| accept(&handle, event.urls()));
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        accept(app, urls);
    }
}

#[tauri::command]
pub(crate) fn take_support_invite(state: tauri::State<'_, PendingInvite>) -> Option<String> {
    state.0.lock().ok()?.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_the_exact_invite_shape() {
        let make = |link: &str| {
            let mut url = Url::parse("domus-remotedesk://invite/").unwrap();
            url.query_pairs_mut().append_pair("link", link);
            url
        };
        let code = format!("RD1.{}.{}", "a".repeat(59), "b".repeat(22));
        let invite = format!("https://desk.example.invalid/convite#{code}");
        assert_eq!(parse(&make(&invite)).as_deref(), Some(invite.as_str()));
        assert!(parse(&make(&invite.replace("https:", "http:"))).is_none());
        assert!(parse(&make(&invite.replace("/convite", "/site"))).is_none());
        let mut duplicate = make(&invite);
        duplicate.query_pairs_mut().append_pair("link", &invite);
        assert!(parse(&duplicate).is_none());
    }
}
