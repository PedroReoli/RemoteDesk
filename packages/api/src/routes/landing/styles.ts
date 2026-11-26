export const landingComponentStyles = `
.icon-compact { width: 14px; height: 14px; }
.icon-medium { width: 16px; height: 16px; }
.pulse-dot-compact { width: 6px; height: 6px; }
.final-actions { display: flex; justify-content: center; gap: 1rem; flex-wrap: wrap; }
.btn-on-dark { color: #fff; border-color: rgb(255 255 255 / 40%); background: transparent; }
.btn-on-dark:hover { border-color: #fff; background: rgb(255 255 255 / 12%); }
.footer-brand { color: #fff; font-family: var(--font-sora); }
.footer-copyright { font-size: 0.8rem; margin-top: 0.35rem; }
.download-modal-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; }
.section-tag-flush { margin-bottom: 0; }
.download-modal-close { background: transparent; border: none; cursor: pointer; color: var(--color-text-muted); padding: 0.25rem; }
.download-modal-title { font-family: var(--font-sora); font-size: 1.45rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--color-text-primary); }
.download-modal-description { font-size: 0.92rem; color: var(--color-text-muted); line-height: 1.5; }
.modal-step-title { display: block; font-size: 0.92rem; color: var(--color-text-primary); }
.modal-step-description { font-size: 0.84rem; color: var(--color-text-muted); }
.download-modal-actions { margin-top: 1.8rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; }
.download-modal-confirm { padding: 0.75rem 1.6rem; font-size: 0.94rem; width: 100%; justify-content: center; }
.download-retry { font-size: 0.78rem; color: var(--color-text-muted); text-align: center; width: 100%; }
.download-retry-link { color: var(--color-text-primary); font-weight: 600; text-decoration: underline; }
`

export const landingStyles = `
:root {
  color-scheme: light;
  --ink: #0b1f2a;
  --ink-soft: #3d5663;
  --ink-muted: #5f7480;
  --paper: #f7f9fa;
  --surface: #ffffff;
  --line: #d8e1e5;
  --accent: #f4c430;
  --accent-deep: #8a6b00;
  --navy: #0b1f2a;
  --navy-2: #123445;
  --good: #147d64;
  --focus: #0b63ce;
  --radius: 14px;
  --shadow: 0 16px 44px rgba(11, 31, 42, .10);
  --font-ui: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-display: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
}

*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  min-width: 320px;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-ui);
  font-size: clamp(15px, .35vw + 14px, 17px);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
img, svg { display: block; max-width: 100%; }
a { color: inherit; }
a:focus-visible, button:focus-visible, summary:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 3px;
  border-radius: 6px;
}
.skip-link {
  position: absolute;
  left: 1rem;
  top: -5rem;
  z-index: 200;
  padding: .75rem 1rem;
  background: var(--navy);
  color: #fff;
  border-radius: 8px;
}
.skip-link:focus { top: 1rem; }
.container { width: min(100% - 2rem, 1120px); margin-inline: auto; }
.site-header {
  position: sticky;
  top: 0;
  z-index: 100;
  background: rgba(247, 249, 250, .94);
  border-bottom: 1px solid var(--line);
  backdrop-filter: blur(12px);
}
.nav {
  min-height: 68px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.brand { display: inline-flex; align-items: center; gap: .65rem; text-decoration: none; font-weight: 750; letter-spacing: -.02em; }
.brand-mark {
  width: 34px; height: 34px; border-radius: 10px;
  display: grid; place-items: center;
  background: var(--navy); color: var(--accent);
  font-family: var(--font-display); font-size: 1.05rem;
}
.brand span { color: var(--ink-soft); font-weight: 550; }
.nav-links { display: flex; align-items: center; gap: clamp(.75rem, 2vw, 1.5rem); }
.nav-links a { color: var(--ink-soft); text-decoration: none; font-size: .92rem; }
.nav-links a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 4px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: .5rem;
  min-height: 44px; padding: .7rem 1.15rem;
  border: 1px solid transparent; border-radius: 10px;
  font: inherit; font-weight: 700; text-decoration: none; cursor: pointer;
  transition: transform .18s ease, background-color .18s ease, border-color .18s ease;
}
.btn:hover { transform: translateY(-1px); }
.btn-primary { background: var(--accent); color: var(--navy); border-color: #d9ae16; }
.btn-primary:hover { background: #ffd84d; }
.btn-secondary { background: transparent; color: var(--ink); border-color: var(--line); }
.btn-secondary:hover { border-color: var(--ink-soft); }
.hero { padding: clamp(3rem, 8vw, 6rem) 0 clamp(2.5rem, 6vw, 4.5rem); }
.hero-grid { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(280px, .95fr); gap: clamp(2rem, 5vw, 4.5rem); align-items: center; }
.eyebrow {
  display: inline-flex; align-items: center; gap: .5rem;
  padding: .35rem .8rem; border-radius: 999px;
  background: #fff5cf; color: var(--accent-deep);
  border: 1px solid #e7c854; font-size: .8rem; font-weight: 750; letter-spacing: .07em; text-transform: uppercase;
}
.eyebrow::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--good); }
h1, h2, h3 { font-family: var(--font-display); letter-spacing: -.03em; line-height: 1.12; margin: 0; }
h1 { margin-block: 1.1rem 1rem; font-size: clamp(2.4rem, 6vw, 4.2rem); max-width: 13ch; }
h2 { font-size: clamp(2rem, 4.4vw, 3.1rem); max-width: 18ch; }
h3 { font-size: 1.2rem; }
.lede { margin: 0 0 1.75rem; max-width: 61ch; color: var(--ink-soft); font-size: clamp(1rem, 1.2vw, 1.15rem); }
.cta-row { display: flex; flex-wrap: wrap; gap: .75rem; margin-bottom: 1.5rem; }
.trust-row { display: flex; flex-wrap: wrap; gap: .6rem 1.4rem; color: var(--ink-muted); font-size: .86rem; }
.trust-row span { display: inline-flex; align-items: center; gap: .45rem; }
.trust-row span::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--good); }
.app-card {
  background: var(--navy); color: #e8f1f4; border: 1px solid #31566a;
  border-radius: 18px; box-shadow: var(--shadow); overflow: hidden;
}
.app-card-bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .8rem 1.1rem; background: #081820; border-bottom: 1px solid #31566a; }
.app-card-bar strong { font-size: .82rem; font-weight: 650; }
.window-dots { display: flex; gap: .4rem; }
.window-dots i { width: 9px; height: 9px; border-radius: 50%; background: #3a5a68; }
.window-dots i:first-child { background: var(--accent); }
.app-card-body { padding: clamp(1.1rem, 3vw, 1.75rem); display: grid; gap: .9rem; }
.panel { padding: 1rem; border-radius: 12px; background: rgba(255,255,255,.055); border: 1px solid rgba(255,255,255,.12); }
.panel-label { margin: 0 0 .6rem; color: #9fb8c2; font-size: .75rem; font-weight: 750; text-transform: uppercase; letter-spacing: .09em; }
.code-line { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.code-value { font-family: var(--font-display); font-size: clamp(1.5rem, 4vw, 2.1rem); letter-spacing: .12em; }
.copy-btn { min-height: 38px; padding: .4rem .75rem; border-radius: 8px; background: rgba(244,196,48,.14); border: 1px solid rgba(244,196,48,.42); color: var(--accent); font: inherit; font-size: .82rem; font-weight: 700; cursor: pointer; }
.copy-btn:hover { background: rgba(244,196,48,.22); }
.note { margin: .6rem 0 0; color: #9fb8c2; font-size: .78rem; }
.consent { display: grid; grid-template-columns: 36px 1fr auto; gap: .8rem; align-items: center; }
.consent-icon { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 9px; background: rgba(20,125,100,.18); color: #72d6b6; }
.consent strong, .consent small { display: block; }
.consent small { color: #9fb8c2; }
.pill { padding: .25rem .55rem; border-radius: 999px; background: rgba(20,125,100,.2); color: #72d6b6; font-size: .72rem; font-weight: 700; }
.section { padding: clamp(3.5rem, 8vw, 6rem) 0; }
.section-muted { background: #eef3f5; border-block: 1px solid var(--line); }
.section-head { display: grid; gap: .8rem; max-width: 720px; margin-bottom: 2.2rem; }
.section-head p { margin: 0; color: var(--ink-soft); }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 1.4rem; }
.card p { margin: .55rem 0 0; color: var(--ink-soft); font-size: .94rem; }
.card-number { color: var(--accent-deep); font-size: .78rem; font-weight: 800; letter-spacing: .08em; }
.cta-band {
  display: grid; gap: 1rem; place-items: center; text-align: center;
  padding: clamp(2rem, 6vw, 4rem) 1.5rem;
  border-radius: 18px; background: var(--navy); color: #fff;
}
.cta-band p { max-width: 62ch; margin: 0; color: #b9cbd2; }
.site-footer { border-top: 1px solid var(--line); padding: 2rem 0; color: var(--ink-muted); font-size: .85rem; }
.footer-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; }
.footer-links { display: flex; flex-wrap: wrap; gap: 1rem; }

@media (max-width: 860px) {
  .hero-grid { grid-template-columns: 1fr; }
  h1 { max-width: 16ch; }
  .grid-3 { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .container { width: min(100% - 1.25rem, 1120px); }
  .nav { min-height: 60px; }
  .nav-links { display: none; }
  .brand span { display: none; }
  .nav .btn { padding-inline: .85rem; font-size: .85rem; }
  .hero { padding-top: 2.25rem; }
  h1 { font-size: clamp(2.1rem, 10vw, 3rem); max-width: none; }
  .cta-row .btn { width: 100%; }
  .trust-row { gap: .45rem 1rem; }
  .consent { grid-template-columns: 32px 1fr; }
  .consent .pill { grid-column: 2; justify-self: start; }
  .footer-row, .footer-links { align-items: flex-start; flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, *::before, *::after {
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
  }
}
`
