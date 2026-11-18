import type { FastifyPluginAsync } from 'fastify'
import { API_VERSION } from '../server.js'

export const landingRoutes: FastifyPluginAsync = async (app) => {
  const landingHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Domus RemoteDesk — Acesso Remoto Seguro e Descomplicado</title>
  <meta name="description" content="Plataforma corporativa de suporte remoto e helpdesk Domus. Criptografia ponta a ponta, aprovação humana no Windows e zero atrito.">
  <style>
    :root {
      --color-border: #FFDE59;
      --color-bg-primary: #001E24;
      --color-bg-secondary: #0F273F;
      --color-surface: #153350;
      --color-surface-hover: #1b4063;
      --color-text-primary: #FFFFFF;
      --color-text-muted: #94A3B8;
      --color-accent: #FFDE59;
      --color-accent-text: #0F273F;
      --color-success: #10B981;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Sora', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: linear-gradient(180deg, var(--color-bg-primary) 0%, var(--color-bg-secondary) 100%);
      color: var(--color-text-primary);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    header {
      border-bottom: 1px solid rgba(255, 222, 89, 0.15);
      backdrop-filter: blur(12px);
      background: rgba(15, 39, 63, 0.85);
      position: sticky;
      top: 0;
      z-index: 50;
    }
    .nav-container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 1rem 1.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      text-decoration: none;
      color: #fff;
    }
    .brand-logo {
      width: 2rem;
      height: 2rem;
      border-radius: 0.5rem;
      background: var(--color-accent);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-accent-text);
      font-weight: 800;
      font-size: 1.125rem;
    }
    .brand-name {
      font-weight: 700;
      font-size: 1.125rem;
      letter-spacing: -0.02em;
    }
    .brand-badge {
      font-size: 0.7rem;
      background: rgba(255, 222, 89, 0.15);
      color: var(--color-accent);
      border: 1px solid rgba(255, 222, 89, 0.3);
      padding: 0.2rem 0.5rem;
      border-radius: 9999px;
      font-weight: 600;
    }
    .btn-header {
      background: var(--color-accent);
      color: var(--color-accent-text);
      font-weight: 700;
      font-size: 0.875rem;
      padding: 0.5rem 1.125rem;
      border-radius: 0.5rem;
      text-decoration: none;
      transition: all 0.2s ease;
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }
    .btn-header:hover {
      filter: brightness(1.08);
      transform: translateY(-1px);
      box-shadow: 0 4px 14px rgba(255, 222, 89, 0.3);
    }
    main {
      flex: 1;
      max-width: 1120px;
      margin: 0 auto;
      padding: 3.5rem 1.5rem 4rem;
      width: 100%;
    }
    .hero {
      text-align: center;
      max-width: 820px;
      margin: 0 auto 4rem;
    }
    .hero-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: rgba(255, 222, 89, 0.1);
      border: 1px solid rgba(255, 222, 89, 0.3);
      color: var(--color-accent);
      padding: 0.35rem 0.9rem;
      border-radius: 9999px;
      font-size: 0.8125rem;
      font-weight: 600;
      margin-bottom: 1.5rem;
    }
    .pulse-dot {
      width: 8px;
      height: 8px;
      background: var(--color-success);
      border-radius: 50%;
      box-shadow: 0 0 8px var(--color-success);
    }
    h1 {
      font-size: clamp(2.2rem, 5vw, 3.5rem);
      font-weight: 800;
      line-height: 1.15;
      letter-spacing: -0.03em;
      margin-bottom: 1.25rem;
    }
    h1 span {
      color: var(--color-accent);
    }
    .hero-lead {
      font-size: clamp(1rem, 2vw, 1.2rem);
      color: var(--color-text-muted);
      margin-bottom: 2.5rem;
      max-width: 680px;
      margin-left: auto;
      margin-right: auto;
    }
    .download-card {
      background: var(--color-surface);
      border: 1px solid rgba(255, 222, 89, 0.35);
      border-radius: 1rem;
      padding: 2.25rem 2rem;
      box-shadow: 0 20px 40px -15px rgba(0, 0, 0, 0.5);
      max-width: 580px;
      margin: 0 auto;
      text-align: center;
    }
    .btn-download {
      background: var(--color-accent);
      color: var(--color-accent-text);
      font-size: 1.125rem;
      font-weight: 800;
      padding: 1rem 2rem;
      border-radius: 0.625rem;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      width: 100%;
      transition: all 0.2s ease;
      cursor: pointer;
      border: none;
    }
    .btn-download:hover {
      filter: brightness(1.08);
      transform: translateY(-2px);
      box-shadow: 0 8px 24px rgba(255, 222, 89, 0.35);
    }
    .btn-download svg {
      width: 1.5rem;
      height: 1.5rem;
    }
    .download-meta {
      margin-top: 1rem;
      font-size: 0.8125rem;
      color: var(--color-text-muted);
      display: flex;
      justify-content: center;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .download-meta strong {
      color: #fff;
    }
    .features-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 1.5rem;
      margin-top: 5rem;
    }
    .feature-card {
      background: rgba(21, 51, 80, 0.6);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 0.875rem;
      padding: 1.75rem;
      transition: all 0.2s ease;
    }
    .feature-card:hover {
      border-color: rgba(255, 222, 89, 0.3);
      transform: translateY(-2px);
    }
    .feature-icon {
      width: 2.75rem;
      height: 2.75rem;
      border-radius: 0.625rem;
      background: rgba(255, 222, 89, 0.12);
      color: var(--color-accent);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.35rem;
      margin-bottom: 1.25rem;
    }
    .feature-title {
      font-size: 1.125rem;
      font-weight: 700;
      margin-bottom: 0.5rem;
      letter-spacing: -0.01em;
    }
    .feature-desc {
      font-size: 0.875rem;
      color: var(--color-text-muted);
      line-height: 1.6;
    }
    .steps-section {
      margin-top: 5rem;
      text-align: center;
    }
    .steps-heading {
      font-size: 1.875rem;
      font-weight: 800;
      margin-bottom: 0.5rem;
      letter-spacing: -0.02em;
    }
    .steps-sub {
      color: var(--color-text-muted);
      font-size: 1rem;
      margin-bottom: 3rem;
    }
    .steps-container {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 1.5rem;
      text-align: left;
    }
    .step-item {
      background: rgba(15, 39, 63, 0.7);
      border: 1px solid rgba(255, 222, 89, 0.15);
      border-radius: 0.75rem;
      padding: 1.5rem;
    }
    .step-number {
      font-size: 0.75rem;
      font-weight: 800;
      color: var(--color-accent);
      background: rgba(255, 222, 89, 0.15);
      padding: 0.25rem 0.6rem;
      border-radius: 0.35rem;
      display: inline-block;
      margin-bottom: 0.75rem;
    }
    .step-title {
      font-size: 1rem;
      font-weight: 700;
      margin-bottom: 0.5rem;
    }
    .step-desc {
      font-size: 0.85rem;
      color: var(--color-text-muted);
    }
    footer {
      border-top: 1px solid rgba(255, 222, 89, 0.15);
      padding: 2.5rem 1.5rem;
      text-align: center;
      font-size: 0.8125rem;
      color: var(--color-text-muted);
      background: var(--color-bg-primary);
    }
    footer a {
      color: var(--color-accent);
      text-decoration: none;
    }
    footer a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <header>
    <div class="nav-container">
      <a href="/site" class="brand">
        <div class="brand-logo">D</div>
        <div class="brand-name">Domus RemoteDesk</div>
        <span class="brand-badge">v${API_VERSION}</span>
      </a>
      <a href="/download" class="btn-header">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        Baixar .exe
      </a>
    </div>
  </header>

  <main>
    <section class="hero">
      <div class="hero-pill">
        <div class="pulse-dot"></div>
        Acesso Remoto Rápido · Windows 10/11
      </div>
      <h1>Suporte técnico seguro e <span>sem atrito</span>.</h1>
      <p class="hero-lead">
        Conecte-se com seu técnico de confiança em segundos. Sem senhas gravadas, com consentimento humano local no Windows e criptografia de ponta a ponta.
      </p>

      <div class="download-card">
        <a href="/download" class="btn-download" id="cta-download">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          Baixar Domus RemoteDesk
        </a>
        <div class="download-meta" id="meta-text">
          <span>Versão: <strong>v${API_VERSION}</strong></span>
          <span>Compatível: <strong>Windows 10/11 (64-bit)</strong></span>
          <span id="file-size-info">Instalador oficial verificado</span>
        </div>
      </div>
    </section>

    <section class="steps-section">
      <h2 class="steps-heading">Como funciona em 3 passos</h2>
      <p class="steps-sub">Simples para quem recebe suporte, potente para quem atende.</p>
      <div class="steps-container">
        <div class="step-item">
          <span class="step-number">PASSO 1</span>
          <h3 class="step-title">1. Baixe e abra</h3>
          <p class="step-desc">Sem instalação complexa e sem exigir login para o cliente atendido. Basta abrir o aplicativo.</p>
        </div>
        <div class="step-item">
          <span class="step-number">PASSO 2</span>
          <h3 class="step-title">2. Copie o código</h3>
          <p class="step-desc">Gere seu código de acesso temporário com 1 clique e envie para o técnico de confiança.</p>
        </div>
        <div class="step-item">
          <span class="step-number">PASSO 3</span>
          <h3 class="step-title">3. Autorize no Windows</h3>
          <p class="step-desc">Você confere a identidade do prestador no diálogo nativo do Windows e encerra a qualquer momento.</p>
        </div>
      </div>
    </section>

    <section class="features-grid">
      <div class="feature-card">
        <div class="feature-icon">🔒</div>
        <h3 class="feature-title">Criptografia Ponta a Ponta</h3>
        <p class="feature-desc">Canal cifrado ChaCha20-Poly1305 com troca mútua de chaves efêmeras X25519. Nem mesmo nosso servidor consegue decodificar sua tela.</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">🛡️</div>
        <h3 class="feature-title">Consentimento Soberano</h3>
        <p class="feature-desc">Nenhum mouse ou tela é transmitido sem autorização explícita na janela oficial do Windows. Imune a injeções em navegador.</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">⚡</div>
        <h3 class="feature-title">Fluidez & Alta Taxa de Quadros</h3>
        <p class="feature-desc">Engine nativa em Rust com streaming otimizado de até 15–30 FPS e resposta imediata de teclado e mouse.</p>
      </div>
    </section>
  </main>

  <footer>
    <p>© 2026 Domus Desenvolvimento de Software. Domus RemoteDesk v${API_VERSION}. Todos os direitos reservados.</p>
    <p style="margin-top: 0.5rem;">
      <a href="/download">Download Direto</a> · <a href="/download/info">Informações da Versão</a> · <a href="/readyz">Status do Serviço</a>
    </p>
  </footer>

  <script>
    // Carrega tamanho e informações em tempo real da API
    fetch('/download/info')
      .then(res => res.json())
      .then(data => {
        if (data && data.size) {
          const mb = (data.size / (1024 * 1024)).toFixed(1);
          const sizeEl = document.getElementById('file-size-info');
          if (sizeEl) sizeEl.innerHTML = 'Tamanho: <strong>~' + mb + ' MB</strong>';
        }
      })
      .catch(() => {});
  </script>
</body>
</html>`

  app.get('/site', {
    schema: {
      operationId: 'getLandingPage',
      summary: 'Landing page oficial com informações e download do Domus RemoteDesk',
      tags: ['landing'],
    },
  }, async (_request, reply) => {
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'public, max-age=60')
      .send(landingHtml)
  })
}
