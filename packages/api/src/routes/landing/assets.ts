export const landingScript = `(() => {
  const copyBtn = document.getElementById('copy-code-btn')
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const demoCode = copyBtn.dataset.demoCode || ''
      if (!demoCode || !navigator.clipboard) return
      try {
        await navigator.clipboard.writeText(demoCode)
        const label = copyBtn.querySelector('span')
        if (!label) return
        const original = label.textContent
        label.textContent = 'Copiado!'
        window.setTimeout(() => {
          label.textContent = original
        }, 1800)
      } catch {
        // O navegador pode negar a área de transferência fora de um contexto seguro.
      }
    })
  }

  fetch('/download/info')
    .then((response) => (response.ok ? response.json() : null))
    .then((info) => {
      const badge = document.getElementById('file-size-badge')
      if (!badge || !info || typeof info.size !== 'number') return
      const megabytes = (info.size / (1024 * 1024)).toFixed(1)
      badge.textContent = \`Instalador oficial verificado (~\${megabytes} MB)\`
    })
    .catch(() => {
      // O badge permanece com o texto padrão se os metadados não estiverem disponíveis.
    })
  const modal = document.getElementById('download-modal')
  const closeModal = () => modal?.classList.remove('active')
  document.getElementById('close-modal-btn')?.addEventListener('click', closeModal)
  document.getElementById('ok-modal-btn')?.addEventListener('click', closeModal)
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) closeModal()
  })
  document.querySelectorAll('a[href="/download"]').forEach((link) => {
    link.addEventListener('click', () => {
      window.setTimeout(() => modal?.classList.add('active'), 500)
    })
  })
})()
`
