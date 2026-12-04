import { Eye, Hand, ShieldCheck } from 'lucide-react'
import appIcon from '../../src-tauri/icons/128x128.png'
import { Button } from './ui/button'

export function AboutRemoteDesk({ version, onConnection, onTutorial }: {
  version: string
  onConnection: () => void
  onTutorial: () => void
}) {
  return <section className="domus-about domus-motion-enter" aria-labelledby="about-product">
    <div className="domus-about-intro">
      <img src={appIcon} alt="" width={72} height={72} />
      <div>
        <p className="text-sm text-domus-muted">Domus · Versão {version}</p>
        <h2 id="about-product" className="mt-2 text-2xl font-semibold sm:text-4xl">Ajuda remota com você no controle</h2>
        <p className="mt-3 max-w-xl text-sm leading-6 text-domus-muted">Compartilhe a tela do Windows para receber suporte. Se você presta atendimento, abra o convite da outra pessoa. Na área Agentes, você também pode autorizar um cliente MCP a ajudar com tarefas no seu PC.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={onConnection}>Abrir Conexão</Button>
          <Button variant="outline" onClick={onTutorial}>Ver tutorial</Button>
        </div>
      </div>
    </div>
    <dl className="domus-about-safety">
      <div><dt><ShieldCheck aria-hidden="true" /> Aprovação no Windows</dt><dd>A pessoa atendida revisa quem pediu acesso e autoriza o monitor antes de compartilhar.</dd></div>
      <div><dt><Eye aria-hidden="true" /> Tela ou controle</dt><dd>O convite define se o prestador pode pedir só para ver a tela ou também usar mouse e teclado. A sessão usa um canal cifrado.</dd></div>
      <div><dt><Hand aria-hidden="true" /> Pausa e encerramento</dt><dd>Quem está no computador pode pausar o controle ou encerrar a sessão. Agentes MCP usam as permissões do perfil autorizado.</dd></div>
    </dl>
  </section>
}
