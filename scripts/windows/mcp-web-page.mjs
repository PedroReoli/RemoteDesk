import { randomBytes } from 'node:crypto'

export function page(res, html, status = 200, nonce) {
  const contentPolicy = "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': nonce ? `${contentPolicy}; script-src 'nonce-${nonce}'` : contentPolicy,
    'referrer-policy': nonce ? 'no-referrer' : 'same-origin', 'x-content-type-options': 'nosniff',
  })
  res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Domus RemoteDesk</title><link rel="stylesheet" href="/appearance.css"></head><body><main><header><img src="/remotedesk.png" width="36" height="36" alt="">Domus RemoteDesk</header>${html}</main></body></html>`)
}

export function completeApproval(res, redirect) {
  const nonce = randomBytes(24).toString('base64url')
  const href = redirect.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  // Serve a new document on this origin before navigating. Chromium can apply
  // the form's CSP across HTTP redirects, including the redirect to ChatGPT.
  return page(res, `<h1>Diagnóstico autorizado</h1>
    <p>Aguarde enquanto voltamos ao ChatGPT.</p>
    <a id="oauth-return" href="${href}" rel="noreferrer">Voltar ao ChatGPT</a>
    <script nonce="${nonce}">window.location.replace(document.getElementById('oauth-return').href)</script>`,
  200, nonce)
}
