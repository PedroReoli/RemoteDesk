import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { c } from '../cli/colors.js'

export function getDevUserDataDir({ compiled = false, environment = process.env } = {}) {
  const base = environment.LOCALAPPDATA || environment.TEMP
  if (!base) throw new Error('LOCALAPPDATA/TEMP indisponíveis; não é seguro compartilhar um perfil WebView2.')
  return path.resolve(base, compiled ? 'com.domus.remotedesk.preview' : 'com.domus.remotedesk.dev')
}

export function prepareDesktopEnvironment({ compiled = false, environment = process.env, logger = console } = {}) {
  const directory = getDevUserDataDir({ compiled, environment })
  environment.WEBVIEW2_USER_DATA_FOLDER = directory
  logger.log(`\nPerfil WebView2 isolado: ${directory}`)
  logger.log('Se houver conflito de processo ou porta, encerre a instância pelo menu Sair com segurança. O launcher não encerra processos nem apaga arquivos.')
  return directory
}

export function launchCompiled(executable, { spawnProcess = spawn, environment = process.env, logger = console } = {}) {
  const directory = getDevUserDataDir({ compiled: true, environment })
  return new Promise((resolve, reject) => {
    const child = spawnProcess(executable, [], {
      detached: false,
      stdio: 'inherit',
      env: { ...environment, WEBVIEW2_USER_DATA_FOLDER: directory },
    })
    child.once('error', () => {
      logger.error('Falha ao iniciar o processo desktop. Confira o executável e suas permissões.')
      reject(new Error('Processo desktop não iniciado.'))
    })
    child.once('spawn', () => {
      logger.log(`Processo iniciado (PID ${child.pid}). Isso ainda não confirma a janela; acompanhe os marcadores [startup] neste terminal.`)
      resolve(child)
    })
    child.once('exit', (code, signal) => {
      if (code !== 0) {
        process.exitCode = 1
        logger.error(`Processo desktop encerrado: código ${code ?? 'indisponível'}, sinal ${signal ?? 'nenhum'}.`)
      }
    })
  })
}

export async function handleDesktopSubmenu(prompt, runCommand, projectRoot) {
  console.log(`\n${c.bold}${c.cyan}APLICATIVO DESKTOP${c.reset}`)
  console.log('[1] Desenvolvimento: Tauri + Vite [PADRÃO / ENTER]')
  console.log('[2] Executável release compilado, com diagnóstico no terminal')
  console.log('[3] Orientações de diagnóstico (somente leitura)')
  console.log('[0] Voltar')
  const choice = (await prompt('Escolha [1]: ')) || '1'
  if (choice === '1') {
    prepareDesktopEnvironment()
    console.log('O Vite deve escutar em 1420. Running confirma apenas o início do processo; não comprova janela visível.')
    console.log('Marcadores: building-runtime → window-created-setup-entered → tray-ready → setup-returned → protection-ready; page-load identifica o carregamento do WebView.')
    runCommand('pnpm dev:app', 'Iniciar Tauri + Vite')
  } else if (choice === '2') {
    const executable = path.resolve(projectRoot, 'apps/desktop/src-tauri/target/release/domus-remotedesk.exe')
    if (!fs.existsSync(executable)) {
      console.log('Release ainda não compilado. Use Builds do projeto ou a opção [1]. Um binário debug depende do Vite e não será aberto isoladamente.')
      return
    }
    await launchCompiled(executable)
  } else if (choice === '3') {
    console.log('Nenhum processo será encerrado e nenhum cache será apagado.')
    console.log('Último marcador building-runtime: criação do runtime/WebView ainda não completou o setup.')
    console.log('Último marcador window-created-setup-entered: investigar instalação da bandeja.')
    console.log('loading-revocations/loading-audit: armazenamento sendo verificado fora da thread de interface; IPC permanece bloqueado.')
    console.log('protection-blocked: falha de proteção local; preserve os arquivos para recuperação.')
    console.log('protection-ready sem page-load: investigar navegação/WebView/Vite. A ordem de page-load e setup pode variar.')
  } else if (choice !== '0') {
    throw new Error('Opção desktop inválida.')
  }
}
