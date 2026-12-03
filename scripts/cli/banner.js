import { c } from './colors.js'

export function renderOpsBanner({ version = '0.1.21' } = {}) {
  console.clear()
  console.log(`
  ${c.cyan}${c.bold}██████╗  ██████╗ ███╗   ███╗██╗   ██╗███████╗${c.reset}
  ${c.cyan}${c.bold}██╔══██╗██╔═══██╗████╗ ████║██║   ██║██╔════╝${c.reset}
  ${c.brightBlue}${c.bold}██║  ██║██║   ██║██╔████╔██║██║   ██║███████╗${c.reset}
  ${c.brightBlue}${c.bold}██║  ██║██║   ██║██║╚██╔╝██║██║   ██║╚════██║${c.reset}
  ${c.blue}${c.bold}██████╔╝╚██████╔╝██║ ╚═╝ ██║╚██████╔╝███████║${c.reset}
  ${c.blue}${c.bold}╚═════╝  ╚═════╝ ╚═╝     ╚═╝ ╚═════╝ ╚══════╝${c.reset}
    ${c.yellow}${c.bold}REMOTEDESK — OPERAÇÕES SEGURAS${c.reset} ${c.dim}(v${version})${c.reset}
    ${c.gray}Domus — Sua Solução Digital • Plataforma Corporativa${c.reset}
  `)
}
