import { execSync, spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { c } from '../cli/colors.js'

export function getDevUserDataDir() {
  const base = process.env.LOCALAPPDATA || process.env.TEMP || ''
  return path.resolve(base, 'com.domus.remotedesk.dev')
}

export function cleanupLingeringProcesses() {
  let cleanedAny = false

  try {
    const output = execSync('tasklist /FI "IMAGENAME eq domus-remotedesk.exe" /NH', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    if (output.includes('domus-remotedesk.exe')) {
      execSync('taskkill /F /IM domus-remotedesk.exe /T', { stdio: 'ignore' })
      cleanedAny = true
    }
  } catch {
    // Process not found or already terminated
  }

  return cleanedAny
}

export function cleanupPort(port = 1420) {
  try {
    const netstat = execSync(`netstat -ano -p tcp`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const lines = netstat.split('\n')
    for (const line of lines) {
      if (line.includes(`:${port}`) && line.includes('LISTENING')) {
        const parts = line.trim().split(/\s+/)
        const pid = parts[parts.length - 1]
        if (pid && pid !== '0' && Number(pid) !== process.pid) {
          execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' })
          return true
        }
      }
    }
  } catch {
    // Port already free
  }
  return false
}

export function prepareDesktopEnvironment({ forceClean = false } = {}) {
  const devDir = getDevUserDataDir()
  process.env.WEBVIEW2_USER_DATA_FOLDER = devDir

  console.log(`\n  ${c.dim}▸ Verificando integridade e liberando ambiente Desktop...${c.reset}`)

  const killedProc = cleanupLingeringProcesses()
  if (killedProc) {
    console.log(`  ${c.yellow}⚠${c.reset} Processos órfãos de domus-remotedesk.exe foram finalizados com segurança.`)
  } else {
    console.log(`  ${c.green}✔${c.reset} Nenhum processo concorrente bloqueando o binário.`)
  }

  const freedPort = cleanupPort(1420)
  if (freedPort) {
    console.log(`  ${c.yellow}⚠${c.reset} Porta 1420 estava ocupada e foi liberada para o Vite.`)
  } else {
    console.log(`  ${c.green}✔${c.reset} Porta 1420 do frontend pronta.`)
  }

  const ebWebView = path.join(devDir, 'EBWebView')
  if (forceClean && fs.existsSync(ebWebView)) {
    try {
      fs.rmSync(ebWebView, { recursive: true, force: true, maxRetries: 3 })
      console.log(`  ${c.green}✔${c.reset} Cache e locks do WebView2 foram limpos com sucesso.`)
    } catch {
      console.log(`  ${c.yellow}⚠${c.reset} Não foi possível limpar o cache do WebView2 (algum arquivo pode estar em uso).`)
    }
  }

  console.log(`  ${c.green}✔${c.reset} Diretório WebView2 isolado em: ${c.white}${devDir}${c.reset}\n`)
}

export async function handleDesktopSubmenu(prompt, runCommand, projectRoot) {
  console.log(`\n  ${c.bold}${c.cyan}SUBMENU: APLICATIVO DESKTOP (DOMUS REMOTEDESK)${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Iniciar em Modo Dev (Tauri Dev + Vite com Hot-Reload) ${c.green}${c.bold}[PADRÃO / ENTER]${c.reset}`)
  console.log(`  ${c.bold}[2]${c.reset} Abrir Executável Compilado (Abertura Imediata sem compilar Rust)`)
  console.log(`  ${c.bold}[3]${c.reset} Limpeza Preventiva (Encerrar processos órfãos e destravar WebView2)`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = (await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `)) || '1'

  if (sub === '1') {
    prepareDesktopEnvironment()
    console.log(`  ${c.cyan}💡 DICA:${c.reset} ${c.dim}O modo desenvolvimento compila o Rust e mantém o terminal conectado ao Vite.${c.reset}`)
    console.log(`  ${c.dim}   Assim que aparecer ${c.white}"Running target\\debug\\domus-remotedesk.exe"${c.reset}, o aplicativo ${c.green}${c.bold}já estará aberto${c.reset}${c.dim}.${c.reset}`)
    console.log(`  ${c.dim}   (Procure o ícone do Domus RemoteDesk na barra de tarefas ou use Alt+Tab).${c.reset}\n`)
    runCommand('pnpm dev:app', 'Iniciar aplicativo Tauri + frontend Vite')
  } else if (sub === '2') {
    prepareDesktopEnvironment()
    const debugExe = path.resolve(projectRoot, 'apps/desktop/src-tauri/target/debug/domus-remotedesk.exe')
    const releaseExe = path.resolve(projectRoot, 'apps/desktop/src-tauri/target/release/domus-remotedesk.exe')
    const targetExe = fs.existsSync(releaseExe) ? releaseExe : fs.existsSync(debugExe) ? debugExe : null

    if (!targetExe) {
      console.log(`  ${c.yellow}⚠ Executável compilado ainda não encontrado. Compilando binário dev...${c.reset}`)
      runCommand('pnpm dev:app', 'Compilando e abrindo aplicativo')
      return
    }

    console.log(`  ${c.cyan}▸${c.reset} Iniciando executável: ${c.white}${targetExe}${c.reset}`)
    const child = spawn(targetExe, [], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        WEBVIEW2_USER_DATA_FOLDER: getDevUserDataDir(),
      },
    })
    child.unref()
    console.log(`  ${c.green}✔${c.reset} ${c.bold}Domus RemoteDesk iniciado com sucesso!${c.reset} (PID: ${child.pid})\n`)
  } else if (sub === '3') {
    prepareDesktopEnvironment({ forceClean: true })
    console.log(`  ${c.green}✔ Limpeza preventiva concluída com sucesso.${c.reset}\n`)
  }
}
