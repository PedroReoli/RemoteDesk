import type { FastifyPluginAsync } from 'fastify'
import { API_VERSION } from '../server.js'
import {
  LANDING_CANONICAL_PATH,
  LANDING_DEMO_CODE,
  LANDING_DEMO_CODE_RAW,
  LANDING_DESCRIPTION,
  LANDING_LOCALE,
  LANDING_OG_TYPE,
  LANDING_THEME_COLOR,
  LANDING_TITLE,
} from './landing/constants.js'
import { landingComponentStyles, landingStyles } from './landing/styles.js'

function buildLandingHtml(nonce: { script: string; style: string }): string {
  return `<!DOCTYPE html>
<html lang="${LANDING_LOCALE}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="${LANDING_THEME_COLOR}">
  <title>${LANDING_TITLE}</title>
  <meta name="description" content="${LANDING_DESCRIPTION}">
  <link rel="canonical" href="${LANDING_CANONICAL_PATH}">
  <meta property="og:type" content="${LANDING_OG_TYPE}">
  <meta property="og:locale" content="${LANDING_LOCALE}">
  <meta property="og:title" content="${LANDING_TITLE}">
  <meta property="og:description" content="${LANDING_DESCRIPTION}">
  <meta property="og:url" content="${LANDING_CANONICAL_PATH}">
  <style nonce="${nonce.style}">
    :root {
      --color-border: #FFDE59;
      --color-bg-primary: #FFFFFF;
      --color-bg-alt: #F8FAFC;
      --color-bg-dark: #001E24;
      --color-bg-secondary: #0F273F;
      --color-surface: #153350;
      --color-text-primary: #0F273F;
      --color-text-muted: #64748B;
      --color-accent: #FFDE59;
      --color-accent-text: #0F273F;
      --color-success: #059669;
      --color-danger: #EF4444;
      --font-sora: 'Sora', sans-serif;
      --font-sans: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      font-family: var(--font-sans);
      background-color: var(--color-bg-primary);
      color: var(--color-text-primary);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }
    .icon { width: 20px; height: 20px; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; fill: none; display: inline-block; vertical-align: middle; flex-shrink: 0; }
    .icon-lg { width: 26px; height: 26px; }

    header { border-bottom: 1px solid rgba(15, 39, 63, 0.08); background: rgba(255, 255, 255, 0.95); backdrop-filter: blur(14px); position: sticky; top: 0; z-index: 100; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03); }
    .nav-container { max-width: 1240px; margin: 0 auto; padding: 0.9rem 1.5rem; display: flex; justify-content: space-between; align-items: center; gap: 1.5rem; }
    .brand { display: inline-flex; align-items: center; gap: 0.85rem; text-decoration: none; color: var(--color-text-primary); border: 1px solid var(--color-border); border-radius: 12px; padding: 0.3rem 0.7rem; background: rgba(255, 222, 89, 0.1); }
    .brand-symbol { width: 42px; height: 42px; border-radius: 10px; background: linear-gradient(135deg, #FFDE59 0%, #E5C33E 100%); display: flex; align-items: center; justify-content: center; color: #0F273F; box-shadow: 0 4px 14px rgba(255, 222, 89, 0.35); }
    .brand-title { font-family: var(--font-sora); font-size: 1.15rem; font-weight: 700; letter-spacing: -0.02em; }
    .brand-title span { color: #8A6D00; font-weight: 600; }
    .nav-links { display: flex; align-items: center; gap: 1.75rem; }
    .nav-link { color: var(--color-text-muted); text-decoration: none; font-size: 0.92rem; font-weight: 500; transition: color 0.2s ease; display: flex; align-items: center; gap: 0.4rem; }
    .nav-link:hover, .nav-link:focus-visible { color: var(--color-text-primary); text-decoration: underline; text-underline-offset: 4px; }
    .nav-btn { display: inline-flex; align-items: center; gap: 0.5rem; background: var(--color-accent); color: var(--color-accent-text); font-weight: 700; font-size: 0.88rem; padding: 0.55rem 1.25rem; border-radius: 8px; text-decoration: none; transition: all 0.2s ease; box-shadow: 0 2px 8px rgba(255, 222, 89, 0.3); border: 1px solid rgba(220, 175, 10, 0.4); }
    .nav-btn:hover { background: #ffe57a; transform: translateY(-1px); box-shadow: 0 4px 14px rgba(255, 222, 89, 0.45); }
    .nav-btn:focus-visible { outline: 3px solid #0b63ce; outline-offset: 3px; }


    ${landingStyles}

    .container { max-width: 1240px; margin: 0 auto; padding: 0 1.5rem; width: 100%; }

    .hero-section { padding: 4.5rem 0 3.5rem; background: radial-gradient(circle at 50% 0%, rgba(255, 222, 89, 0.15) 0%, transparent 55%), #FFFFFF; position: relative; }
    .hero-grid { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 3.5rem; align-items: center; }
    .hero-badge { display: inline-flex; align-items: center; gap: 0.6rem; padding: 0.4rem 0.95rem; border-radius: 9999px; background: rgba(255, 222, 89, 0.2); border: 1px solid rgba(230, 185, 20, 0.5); color: #8A6D00; font-size: 0.84rem; font-weight: 700; margin-bottom: 1.5rem; }
    .pulse-dot { width: 8px; height: 8px; border-radius: 50%; background-color: var(--color-success); box-shadow: 0 0 10px var(--color-success); animation: pulseAnimation 2s infinite; }
    @keyframes pulseAnimation { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(0.85); } }
    .hero-title { font-family: var(--font-sora); font-size: 3.1rem; font-weight: 700; line-height: 1.15; letter-spacing: -0.03em; margin-bottom: 1.25rem; color: var(--color-text-primary); }
    .domus-highlight { position: relative; display: inline-block; color: var(--color-text-primary); white-space: nowrap; }
    .domus-brush { position: absolute; left: 0; bottom: -4px; width: 100%; height: 7px; background: var(--color-border); opacity: 0.9; border-radius: 9999px; transform: rotate(-1.5deg); pointer-events: none; }
    .hero-desc { font-size: 1.12rem; color: var(--color-text-muted); line-height: 1.65; margin-bottom: 2.2rem; max-width: 580px; }
    .hero-cta-group { display: flex; flex-wrap: wrap; align-items: center; gap: 1.1rem; margin-bottom: 1.8rem; }
    .btn-hero-primary { display: inline-flex; align-items: center; justify-content: center; gap: 0.75rem; background: var(--color-accent); color: var(--color-accent-text); font-family: var(--font-sora); font-weight: 700; font-size: 1.05rem; padding: 0.95rem 2.2rem; border-radius: 10px; text-decoration: none; box-shadow: 0 6px 20px rgba(255, 222, 89, 0.4); border: 1px solid rgba(220, 175, 10, 0.4); transition: all 0.22s ease; }
    .btn-hero-primary:hover { background: #ffe785; transform: translateY(-2px); box-shadow: 0 8px 26px rgba(255, 222, 89, 0.55); }
    .btn-hero-secondary { display: inline-flex; align-items: center; gap: 0.6rem; border: 1.5px solid #CBD5E1; background: #F8FAFC; color: var(--color-text-primary); font-weight: 600; font-size: 0.98rem; padding: 0.92rem 1.6rem; border-radius: 10px; text-decoration: none; transition: all 0.2s ease; }
    .btn-hero-secondary:hover { border-color: var(--color-text-primary); background: #FFFFFF; transform: translateY(-2px); }
    .hero-meta-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 1.5rem; color: var(--color-text-muted); font-size: 0.85rem; }
    .hero-meta-item { display: flex; align-items: center; gap: 0.45rem; }
    .hero-meta-item strong { color: var(--color-text-primary); }

    /* Mockup Desktop Window (Dark Showcase) */
    .mockup-window { background: var(--color-bg-dark); border: 2px solid var(--color-border); border-radius: 16px; overflow: hidden; box-shadow: 0 24px 50px rgba(15, 39, 63, 0.22), 0 0 30px rgba(255, 222, 89, 0.15); position: relative; color: #fff; }
    .mockup-header { background: rgba(15, 39, 63, 0.95); border-bottom: 1px solid rgba(255, 222, 89, 0.2); padding: 0.75rem 1.1rem; display: flex; justify-content: space-between; align-items: center; }
    .mockup-controls { display: flex; gap: 0.45rem; }
    .mockup-dot { width: 11px; height: 11px; border-radius: 50%; }
    .dot-close { background: #FF5F56; }
    .dot-min { background: #FFBD2E; }
    .dot-max { background: #27C93F; }
    .mockup-title { font-size: 0.78rem; font-weight: 600; color: #94A3B8; letter-spacing: 0.02em; }
    .mockup-status { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.72rem; font-weight: 600; color: #34D399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.15rem 0.55rem; border-radius: 9999px; }
    .mockup-body { padding: 1.5rem; display: flex; flex-direction: column; gap: 1.2rem; }
    .mockup-card { background: var(--color-surface); border: 1px solid rgba(255, 222, 89, 0.2); border-radius: 12px; padding: 1.25rem; }
    .mockup-card-title { font-size: 0.75rem; font-weight: 700; color: var(--color-accent); letter-spacing: 0.06em; text-transform: uppercase; margin-bottom: 0.6rem; display: flex; align-items: center; gap: 0.4rem; }
    .code-display { display: flex; align-items: center; justify-content: space-between; background: rgba(0, 30, 36, 0.75); border: 1px solid rgba(255, 222, 89, 0.3); border-radius: 8px; padding: 0.6rem 0.9rem; }
    .code-number { font-family: var(--font-sora); font-size: 1.55rem; font-weight: 700; letter-spacing: 0.16em; color: #fff; }
    .code-copy-btn { background: rgba(255, 222, 89, 0.18); border: 1px solid rgba(255, 222, 89, 0.35); color: var(--color-accent); padding: 0.35rem 0.75rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; transition: all 0.2s ease; }
    .code-copy-btn:hover { background: var(--color-accent); color: var(--color-accent-text); }
    .mockup-footer-note { font-size: 0.75rem; color: #94A3B8; margin-top: 0.5rem; }
    .mockup-dialog-preview { background: rgba(0, 30, 36, 0.85); border: 1px solid rgba(255, 222, 89, 0.3); border-radius: 10px; padding: 0.9rem 1.1rem; display: flex; align-items: center; gap: 0.9rem; }
    .dialog-icon { width: 36px; height: 36px; border-radius: 8px; background: rgba(255, 222, 89, 0.15); border: 1px solid rgba(255, 222, 89, 0.3); color: var(--color-accent); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .dialog-text { flex: 1; }
    .dialog-heading { font-size: 0.82rem; font-weight: 700; color: #fff; }
    .dialog-sub { font-size: 0.74rem; color: #94A3B8; }
    .dialog-badge { font-size: 0.72rem; font-weight: 600; padding: 0.25rem 0.6rem; border-radius: 6px; background: rgba(16, 185, 129, 0.2); color: #34D399; border: 1px solid rgba(16, 185, 129, 0.35); }

    section { padding: 5rem 0; }
    .section-alt { background-color: var(--color-bg-alt); }
    .section-header { text-align: center; max-width: 720px; margin: 0 auto 3.5rem; }
    .section-tag { font-size: 0.82rem; font-weight: 700; color: #8A6D00; background: rgba(255, 222, 89, 0.25); border: 1px solid rgba(230, 185, 20, 0.4); padding: 0.3rem 0.8rem; border-radius: 9999px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 0.8rem; display: inline-flex; align-items: center; gap: 0.4rem; }
    .section-title { font-family: var(--font-sora); font-size: 2.35rem; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 1rem; line-height: 1.25; color: var(--color-text-primary); }
    .section-desc { font-size: 1.05rem; color: var(--color-text-muted); line-height: 1.6; }

    .steps-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.8rem; }
    .step-card { background: #FFFFFF; border: 2px solid var(--color-border); border-radius: 16px; padding: 2.2rem 1.8rem; position: relative; transition: all 0.25s ease; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.04); }
    .step-card:hover { transform: translateY(-4px); box-shadow: 0 12px 30px rgba(15, 39, 63, 0.12); }
    .step-badge { display: inline-block; font-family: var(--font-sora); font-size: 0.72rem; font-weight: 700; color: var(--color-accent); background: var(--color-bg-secondary); padding: 0.25rem 0.65rem; border-radius: 9999px; letter-spacing: 0.05em; margin-bottom: 1.2rem; }
    .step-icon-wrap { width: 52px; height: 52px; border-radius: 12px; background: rgba(255, 222, 89, 0.2); border: 1px solid rgba(230, 185, 20, 0.4); color: var(--color-text-primary); display: flex; align-items: center; justify-content: center; margin-bottom: 1.35rem; }
    .step-title { font-family: var(--font-sora); font-size: 1.25rem; font-weight: 700; margin-bottom: 0.65rem; color: var(--color-text-primary); }
    .step-desc { font-size: 0.95rem; color: var(--color-text-muted); line-height: 1.55; }

    .features-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.8rem; }
    .feature-card { background: #FFFFFF; border: 1.5px solid #E2E8F0; border-radius: 16px; padding: 2rem 1.65rem; transition: all 0.25s ease; display: flex; flex-direction: column; gap: 0.85rem; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03); }
    .feature-card:hover { transform: translateY(-3px); border-color: var(--color-border); box-shadow: 0 10px 24px rgba(15, 39, 63, 0.08); }
    .feature-icon-box { width: 44px; height: 44px; border-radius: 10px; background: var(--color-bg-secondary); color: var(--color-accent); display: flex; align-items: center; justify-content: center; }
    .feature-title { font-family: var(--font-sora); font-size: 1.15rem; font-weight: 700; color: var(--color-text-primary); }
    .feature-desc { font-size: 0.92rem; color: var(--color-text-muted); line-height: 1.55; }

    .comparison-table-wrapper { background: #FFFFFF; border: 1.5px solid #E2E8F0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04); }
    .comparison-table { width: 100%; border-collapse: collapse; text-align: left; }
    .comparison-table th, .comparison-table td { padding: 1.1rem 1.5rem; border-bottom: 1px solid #E2E8F0; font-size: 0.94rem; }
    .comparison-table th { background: var(--color-bg-secondary); font-family: var(--font-sora); font-weight: 700; color: #FFFFFF; text-transform: uppercase; font-size: 0.8rem; letter-spacing: 0.05em; }
    .comparison-table th.col-highlight { color: var(--color-accent); background: var(--color-bg-dark); border-left: 2px solid var(--color-border); border-right: 2px solid var(--color-border); }
    .comparison-table td.col-highlight { background: rgba(255, 222, 89, 0.08); border-left: 2px solid var(--color-border); border-right: 2px solid var(--color-border); font-weight: 600; color: var(--color-text-primary); }
    .status-check { color: var(--color-success); display: inline-flex; align-items: center; gap: 0.4rem; }
    .status-cross { color: #94A3B8; display: inline-flex; align-items: center; gap: 0.4rem; }

    .cta-banner { background: linear-gradient(135deg, var(--color-bg-dark) 0%, var(--color-bg-secondary) 100%); border: 2px solid var(--color-border); border-radius: 20px; padding: 3.5rem 2.5rem; text-align: center; position: relative; box-shadow: 0 16px 40px rgba(15, 39, 63, 0.2); color: #fff; }
    .cta-banner-title { font-family: var(--font-sora); font-size: 2.2rem; font-weight: 700; margin-bottom: 0.9rem; letter-spacing: -0.02em; }
    .cta-banner-desc { font-size: 1.05rem; color: #CBD5E1; max-width: 620px; margin: 0 auto 2.2rem; }

    footer { border-top: 1px solid rgba(255, 222, 89, 0.2); background: var(--color-bg-secondary); padding: 3rem 0; font-size: 0.88rem; color: #94A3B8; margin-top: auto; }
    .footer-flex { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1.5rem; }
    .footer-links { display: flex; gap: 1.6rem; align-items: center; }
    .footer-link { color: #94A3B8; text-decoration: none; transition: color 0.2s ease; }
    .footer-link:hover { color: var(--color-accent); }

    .faq-grid { display: flex; flex-direction: column; gap: 0.85rem; max-width: 820px; margin: 0 auto; }
    .faq-item { background: #FFFFFF; border: 1.5px solid #E2E8F0; border-radius: 12px; overflow: hidden; transition: all 0.2s ease; box-shadow: 0 2px 6px rgba(0,0,0,0.02); }
    .faq-item[open] { border-color: var(--color-border); box-shadow: 0 4px 16px rgba(15,39,63,0.06); }
    .faq-summary { padding: 1.15rem 1.4rem; font-family: var(--font-sora); font-weight: 600; font-size: 1.02rem; cursor: pointer; display: flex; justify-content: space-between; align-items: center; user-select: none; list-style: none; color: var(--color-text-primary); }
    .faq-summary::-webkit-details-marker { display: none; }
    .faq-chevron { width: 18px; height: 18px; transition: transform 0.2s ease; stroke: var(--color-text-muted); }
    .faq-item[open] .faq-chevron { transform: rotate(180deg); stroke: var(--color-text-primary); }
    .faq-content { padding: 0 1.4rem 1.2rem; font-size: 0.94rem; color: var(--color-text-muted); line-height: 1.6; border-top: 1px solid #F1F5F9; margin-top: 0.4rem; padding-top: 0.8rem; }

    /* Modal de Pós-Download */
    .download-modal-backdrop { position: fixed; inset: 0; background: rgba(0, 30, 36, 0.82); backdrop-filter: blur(8px); z-index: 999; display: flex; align-items: center; justify-content: center; padding: 1rem; opacity: 0; pointer-events: none; transition: opacity 0.25s ease; }
    .download-modal-backdrop.active { opacity: 1; pointer-events: auto; }
    .download-modal-card { background: #FFFFFF; border: 2px solid var(--color-border); border-radius: 20px; max-width: 520px; width: 100%; padding: 2.2rem; box-shadow: 0 25px 60px rgba(0,0,0,0.3); transform: scale(0.95); transition: transform 0.25s ease; color: var(--color-text-primary); }
    .download-modal-backdrop.active .download-modal-card { transform: scale(1); }
    .modal-step-row { display: flex; align-items: flex-start; gap: 0.9rem; margin-top: 1rem; }
    .modal-step-num { width: 26px; height: 26px; border-radius: 50%; background: var(--color-bg-secondary); color: var(--color-accent); font-weight: 700; font-size: 0.8rem; display: flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 0.15rem; }

    @media (max-width: 980px) {
      .hero-grid { grid-template-columns: 1fr; gap: 2.5rem; }
      .steps-grid, .features-grid { grid-template-columns: 1fr; }
      .hero-title { font-size: 2.3rem; }
      .nav-links { display: none; }
    }
    ${landingComponentStyles}
  </style>
</head>
<body>

  <!-- Header -->
  <header>
    <div class="nav-container">
      <a href="/site" class="brand">
        <div class="brand-symbol">
          <svg class="icon icon-lg" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>
        </div>
        <div class="brand-title">DOMUS <span>RemoteDesk</span></div>
      </a>
      <div class="nav-links">
        <a href="#como-funciona" class="nav-link">Como Funciona</a>
        <a href="#seguranca" class="nav-link">Segurança & Performance</a>
        <a href="#comparativo" class="nav-link">Comparativo</a>
        <a href="#faq" class="nav-link">Dúvidas</a>
        <a href="/docs" class="nav-link" target="_blank" rel="noopener">
          API Docs
          <svg class="icon icon-compact" viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>
      </div>
      <a href="/download" class="nav-btn">
        <svg class="icon" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Baixar para Windows
      </a>
    </div>
  </header>

  <!-- Main Content -->
  <main>
    <!-- Hero Section -->
    <section class="hero-section">
      <div class="container">
        <div class="hero-grid">
          <div>
            <div class="hero-badge">
              <span class="pulse-dot"></span>
              <span>Domus Tecnologia · Protocolo Soberano v${API_VERSION}</span>
            </div>
            <h1 class="hero-title">
              Tecnologia sob medida para<br>
              <span class="domus-highlight">
                acesso e suporte remoto
                <span class="domus-brush"></span>
              </span>
            </h1>
            <p class="hero-desc">
              Plataforma corporativa de suporte e controle remoto desenvolvida pela Domus.
              Criptografia ponta a ponta X25519, consentimento soberano nativo do Windows e alta taxa de quadros sem intermediários invadindo seus dados.
            </p>
            <div class="hero-cta-group">
              <a href="/download" class="btn-hero-primary" id="cta-download">
                <svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Baixar Domus RemoteDesk
              </a>
              <a href="/docs" class="btn-hero-secondary" target="_blank" rel="noopener">
                <svg class="icon" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>
                OpenAPI & Docs
              </a>
            </div>
            <div class="hero-meta-bar">
              <div class="hero-meta-item">
                <svg class="icon" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>
                <span>Compatível com <strong>Windows 10 / 11 (64-bit)</strong></span>
              </div>
              <div class="hero-meta-item">
                <svg class="icon" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                <span id="file-size-badge">Instalador oficial verificado (~3.3 MB)</span>
              </div>
            </div>
          </div>

          <!-- Mockup Janela Desktop (Showcase Escuro em Destaque) -->
          <div>
            <div class="mockup-window">
              <div class="mockup-header">
                <div class="mockup-controls">
                  <span class="mockup-dot dot-close"></span>
                  <span class="mockup-dot dot-min"></span>
                  <span class="mockup-dot dot-max"></span>
                </div>
                <div class="mockup-title">Domus RemoteDesk v${API_VERSION}</div>
                <div class="mockup-status">
                  <span class="pulse-dot pulse-dot-compact"></span>
                  TLS 1.3 Ativo
                </div>
              </div>
              <div class="mockup-body">
                <div class="mockup-card">
                  <div class="mockup-card-title">
                    <svg class="icon icon-medium" viewBox="0 0 24 24"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>
                    Código de Conexão Temporário
                  </div>
                  <div class="code-display">
                    <span class="code-number">${LANDING_DEMO_CODE}</span>
                    <button id="copy-code-btn" class="code-copy-btn" type="button" data-demo-code="${LANDING_DEMO_CODE_RAW}">
                      <svg class="icon icon-compact" viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
                      <span>Copiar</span>
                    </button>
                  </div>
                  <div class="mockup-footer-note">Compartilhe este código apenas com o técnico da sua confiança.</div>
                </div>

                <div class="mockup-dialog-preview">
                  <div class="dialog-icon">
                    <svg class="icon" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
                  </div>
                  <div class="dialog-text">
                    <div class="dialog-heading">Consentimento Nativo Windows</div>
                    <div class="dialog-sub">Autorização soberana na janela oficial do sistema operacional</div>
                  </div>
                  <div class="dialog-badge">Fail-Closed</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Como Funciona Section -->
    <section id="como-funciona" class="section-alt">
      <div class="container">
        <div class="section-header">
          <div class="section-tag">
            <svg class="icon icon-medium" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            Fluxo Descomplicado
          </div>
          <h2 class="section-title">
            Como funciona em <span class="domus-highlight">3 passos simples<span class="domus-brush"></span></span>
          </h2>
          <p class="section-desc">Zero atrito para quem precisa de ajuda e controle absoluto para o operador de suporte.</p>
        </div>

        <div class="steps-grid">
          <div class="step-card">
            <span class="step-badge">PASSO 01</span>
            <div class="step-icon-wrap">
              <svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </div>
            <h3 class="step-title">1. Baixe e Abra</h3>
            <p class="step-desc">Sem instalação pesada, sem privilégios de administrador complexos e sem obrigar o cliente atendido a criar conta. Basta abrir o aplicativo leve.</p>
          </div>

          <div class="step-card">
            <span class="step-badge">PASSO 02</span>
            <div class="step-icon-wrap">
              <svg class="icon icon-lg" viewBox="0 0 24 24"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>
            </div>
            <h3 class="step-title">2. Compartilhe o Código</h3>
            <p class="step-desc">Um código efêmero de 6 dígitos é gerado instantaneamente no seu painel. Copie com 1 clique e envie para o técnico corporativo responsável.</p>
          </div>

          <div class="step-card">
            <span class="step-badge">PASSO 03</span>
            <div class="step-icon-wrap">
              <svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
            </div>
            <h3 class="step-title">3. Autorize no Windows</h3>
            <p class="step-desc">Você confere o nome do técnico na janela nativa do Windows e decide se autoriza. Encerre ou pause a transmissão a qualquer segundo.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Segurança & Performance Section -->
    <section id="seguranca">
      <div class="container">
        <div class="section-header">
          <div class="section-tag">
            <svg class="icon icon-medium" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            Arquitetura Soberana
          </div>
          <h2 class="section-title">
            Segurança de nível militar com <span class="domus-highlight">máxima fluidez<span class="domus-brush"></span></span>
          </h2>
          <p class="section-desc">Criado com foco absoluto em soberania de dados, integridade de transmissão e resposta em tempo real.</p>
        </div>

        <div class="features-grid">
          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
            </div>
            <h3 class="feature-title">Criptografia Ponta a Ponta</h3>
            <p class="feature-desc">Troca mútua de chaves efêmeras X25519 e cifra simétrica ChaCha20-Poly1305. Nem o relay da Domus consegue decodificar seus quadros ou comandos.</p>
          </div>

          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            </div>
            <h3 class="feature-title">Consentimento Local Obrigatório</h3>
            <p class="feature-desc">Nenhum mouse ou tela é transmitido sem autorização explícita na janela oficial do Windows. Imune a injeções em navegador ou scripts externos.</p>
          </div>

          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            </div>
            <h3 class="feature-title">Engine Rust em 15–30 FPS</h3>
            <p class="feature-desc">Captura e compressão em Rust nativo com reciclagem de buffers, latência imperceptível e taxa de atualização fluida para diagnósticos rápidos.</p>
          </div>

          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/></svg>
            </div>
            <h3 class="feature-title">Princípio Fail-Closed</h3>
            <p class="feature-desc">Qualquer anomalia de rede, timeout, chave corrompida ou revogação local corta instantaneamente a transmissão e desassocia o controle de entrada.</p>
          </div>

          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>
            </div>
            <h3 class="feature-title">Auditoria e Transparência</h3>
            <p class="feature-desc">Registro estruturado de conexões, identificação verificada do operador e rastreabilidade total sem qualquer gravação oculta de tela.</p>
          </div>

          <div class="feature-card">
            <div class="feature-icon-box">
              <svg class="icon" viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            </div>
            <h3 class="feature-title">Relay Dedicado e Soberano</h3>
            <p class="feature-desc">Infraestrutura hospedada na nuvem dedicada da Domus sob TLS 1.3 e HTTP/2, sem transitar por servidores públicos compartilhados desconhecidos.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Comparativo Section -->
    <section id="comparativo" class="section-alt">
      <div class="container">
        <div class="section-header">
          <div class="section-tag">
            <svg class="icon icon-medium" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
            Transparência Absoluta
          </div>
          <h2 class="section-title">
            Domus RemoteDesk vs <span class="domus-highlight">Soluções Tradicionais<span class="domus-brush"></span></span>
          </h2>
          <p class="section-desc">Entenda por que empresas e profissionais confiam na nossa abordagem transparente e sem bloqueios comerciais.</p>
        </div>

        <div class="comparison-table-wrapper">
          <table class="comparison-table">
            <thead>
              <tr>
                <th>Recurso de Segurança / Uso</th>
                <th class="col-highlight">Domus RemoteDesk</th>
                <th>Soluções Legadas (AnyDesk / TeamViewer)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Criptografia Ponta a Ponta Real</strong></td>
                <td class="col-highlight"><span class="status-check"><svg class="icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Sim (X25519 + ChaCha20)</span></td>
                <td><span class="status-cross"><svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> Proprietária / Em Nuvem Terceira</span></td>
              </tr>
              <tr>
                <td><strong>Consentimento Soberano Local</strong></td>
                <td class="col-highlight"><span class="status-check"><svg class="icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Janela Nativa Windows (Imune a Web)</span></td>
                <td><span class="status-cross"><svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> Injeções de Tela e Web Views</span></td>
              </tr>
              <tr>
                <td><strong>Sem Bloqueios de Timeout Comercial</strong></td>
                <td class="col-highlight"><span class="status-check"><svg class="icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Livre & Sem Telas de Bloqueio</span></td>
                <td><span class="status-cross"><svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> Bloqueios Frequentes com Timeout</span></td>
              </tr>
              <tr>
                <td><strong>Tamanho do Executável</strong></td>
                <td class="col-highlight"><span class="status-check"><svg class="icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Ultraleve (~3.3 MB)</span></td>
                <td><span class="status-cross"><svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> 35 MB a 65 MB</span></td>
              </tr>
              <tr>
                <td><strong>Hospedagem & Relay Próprio</strong></td>
                <td class="col-highlight"><span class="status-check"><svg class="icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Nuvem Dedicada Domus (TLS 1.3)</span></td>
                <td><span class="status-cross"><svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> Servidores Compartilhados no Exterior</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- FAQ Section -->
    <section id="faq">
      <div class="container">
        <div class="section-header">
          <div class="section-tag">
            <svg class="icon icon-medium" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            Tire Suas Dúvidas
          </div>
          <h2 class="section-title">
            Perguntas <span class="domus-highlight">Frequentes<span class="domus-brush"></span></span>
          </h2>
          <p class="section-desc">Entenda como garantimos transparência, segurança soberana e suporte descomplicado.</p>
        </div>

        <div class="faq-grid">
          <details class="faq-item">
            <summary class="faq-summary">
              <span>É seguro permitir o acesso remoto ao meu computador?</span>
              <svg class="icon faq-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
            </summary>
            <div class="faq-content">
              Sim, totalmente. Todo o canal é protegido com criptografia ponta a ponta X25519 e cifra simétrica ChaCha20-Poly1305. A transmissão só é iniciada após você confirmar a identidade do técnico e selecionar explicitamente o monitor na janela protegida oficial do Windows.
            </div>
          </details>

          <details class="faq-item">
            <summary class="faq-summary">
              <span>O técnico pode acessar sem minha presença ou autorização?</span>
              <svg class="icon faq-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
            </summary>
            <div class="faq-content">
              Não. O Domus RemoteDesk segue o princípio fail-closed soberano: não há acesso desassistido secreto. Toda sessão requer um código temporário ou autorização ativa, e cada conexão exige confirmação no diálogo oficial do Windows.
            </div>
          </details>

          <details class="faq-item">
            <summary class="faq-summary">
              <span>Quem precisa de ajuda precisa criar conta ou pagar?</span>
              <svg class="icon faq-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
            </summary>
            <div class="faq-content">
              Nenhuma conta é exigida para quem recebe suporte. Basta baixar o executável leve (~3.3 MB), abri-lo e compartilhar o código temporário com o seu técnico de confiança.
            </div>
          </details>

          <details class="faq-item">
            <summary class="faq-summary">
              <span>Quais são os sistemas operacionais compatíveis?</span>
              <svg class="icon faq-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
            </summary>
            <div class="faq-content">
              O Domus RemoteDesk é otimizado nativamente para computadores com Windows 10 e Windows 11 (64-bit), operando com altíssima taxa de quadros e consumo mínimo de memória.
            </div>
          </details>

          <details class="faq-item">
            <summary class="faq-summary">
              <span>Como encerro a sessão a qualquer momento?</span>
              <svg class="icon faq-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
            </summary>
            <div class="faq-content">
              Você está no controle a cada segundo. Clique em 'Encerrar Atendimento' no aplicativo ou simplesmente feche a janela do RemoteDesk. O corte de entrada de mouse, teclado e tela é imediato e irrecuperável.
            </div>
          </details>
        </div>
      </div>
    </section>

    <!-- Final CTA Banner -->
    <section>
      <div class="container">
        <div class="cta-banner">
          <h2 class="cta-banner-title">Pronto para ter suporte remoto seguro e sem atritos?</h2>
          <p class="cta-banner-desc">Baixe agora o instalador oficial para Windows ou explore nossa API para automações e integrações corporativas.</p>
          <div class="final-actions">
            <a href="/download" class="btn-hero-primary">
              <svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Baixar Domus RemoteDesk
            </a>
            <a href="/docs" class="btn-hero-secondary btn-on-dark" target="_blank" rel="noopener">
              <svg class="icon" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>
              Documentação da API
            </a>
          </div>
        </div>
      </div>
    </section>
  </main>

  <!-- Footer -->
  <footer>
    <div class="container">
      <div class="footer-flex">
        <div>
          <strong class="footer-brand">DOMUS RemoteDesk</strong> — Tecnologia sob medida para transformar seu negócio.
          <div class="footer-copyright">© 2026 Domus Desenvolvimento de Software. Todos os direitos reservados.</div>
        </div>
        <div class="footer-links">
          <a href="/download" class="footer-link">Download Direto</a>
          <a href="/download/info" class="footer-link">Metadados da Versão</a>
          <a href="/docs" class="footer-link">Swagger / OpenAPI</a>
          <a href="/readyz" class="footer-link">Status do Serviço</a>
        </div>
      </div>
    </div>
  </footer>

  <div id="download-modal" class="download-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="download-modal-card">
      <div class="download-modal-header">
        <span class="section-tag section-tag-flush">Download Iniciado</span>
        <button id="close-modal-btn" type="button" class="download-modal-close" aria-label="Fechar aviso de download">
          <svg class="icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <h3 id="modal-title" class="download-modal-title">
        Pronto! Veja como se conectar:
      </h3>
      <p class="download-modal-description">
        O instalador oficial já está sendo baixado no seu navegador. São 3 passos simples para receber ajuda:
      </p>
      <div class="modal-step-row">
        <div class="modal-step-num">1</div>
        <div>
          <strong class="modal-step-title">Abra o instalador baixado</strong>
          <span class="modal-step-description">Clique no arquivo na pasta Downloads ou na barra de downloads do navegador.</span>
        </div>
      </div>
      <div class="modal-step-row">
        <div class="modal-step-num">2</div>
        <div>
          <strong class="modal-step-title">Compartilhe seu código</strong>
          <span class="modal-step-description">Copie o código temporário e envie para o técnico pelo WhatsApp ou telefone.</span>
        </div>
      </div>
      <div class="modal-step-row">
        <div class="modal-step-num">3</div>
        <div>
          <strong class="modal-step-title">Confirme no Windows</strong>
          <span class="modal-step-description">Autorize a transmissão na janela oficial do sistema e pronto!</span>
        </div>
      </div>
      <div class="download-modal-actions">
        <button id="ok-modal-btn" type="button" class="btn-hero-primary download-modal-confirm">
          Entendi, fechar
        </button>
        <span class="download-retry">
          O download não iniciou? <a href="/download" class="download-retry-link">Clique aqui para reiniciar</a>
        </span>
      </div>
    </div>
  </div>

  <script src="/assets/landing.js" nonce="${nonce.script}"></script>
</body>
</html>`
}

export const landingRoutes: FastifyPluginAsync = async (app) => {
  app.get('/assets/support-invite.js', {
    schema: {
      operationId: 'getSupportInviteScript',
      summary: 'JavaScript da página pública de convite',
      tags: ['support'],
      response: { 200: { description: 'Script de abertura do aplicativo', content: { 'application/javascript': { schema: { type: 'string' } } } } },
    },
  }, async (_request, reply) => reply
    .type('application/javascript; charset=utf-8')
    .header('cache-control', 'no-store')
    .send(`const open = document.getElementById('open-invite');
const code = location.hash.slice(1);
if (location.protocol === 'https:' && code.length === 86 && /^RD1\\.[A-Za-z0-9_-]{59}\\.[A-Za-z0-9_-]{22}$/.test(code)) {
  open.href = 'domus-remotedesk://invite/?link=' + encodeURIComponent(location.origin + '/convite#' + code);
  open.hidden = false;
}`))
  app.get('/convite', {
    schema: {
      operationId: 'getSupportInvitePage',
      summary: 'Página pública que encaminha o convite ao aplicativo',
      tags: ['support'],
      response: { 200: { description: 'Página de abertura do convite', content: { 'text/html': { schema: { type: 'string' } } } } },
    },
  }, async (_request, reply) => reply
    .type('text/html; charset=utf-8')
    .header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer')
    .header('x-robots-tag', 'noindex')
    .send(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Convite de suporte | Domus RemoteDesk</title>
</head>
<body>
  <main>
    <h1>Convite de suporte</h1>
    <p><a id="open-invite" hidden>Abrir no RemoteDesk</a></p>
    <p>Se o aplicativo não abrir, copie o endereço completo e cole em <strong>Prestar suporte</strong>.</p>
    <p>A pessoa atendida precisa aprovar o pedido e escolher a tela no Windows.</p>
    <p><a href="/download">Baixar o RemoteDesk para Windows</a></p>
  </main>
  <script src="/assets/support-invite.js" defer></script>
</body>
</html>`))

  app.get('/site', {
    schema: {
      operationId: 'getLandingPage',
      summary: 'Landing page oficial com informações e download do Domus RemoteDesk',
      tags: ['landing'],
    },
  }, async (_request, reply) => {
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(buildLandingHtml(reply.cspNonce))
  })
}
