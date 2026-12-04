import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ui/button'
import { TUTORIAL_STEPS, type TutorialStepId } from '../types/tutorial'
import type { NavPage } from './LeftSidebar'

export interface TutorialCoachmarkProps {
  active: boolean
  index: number
  scope: RefObject<HTMLElement | null>
  onNext: () => void
  onPrevious: () => void
  onGoTo: (index: number) => void
  onRestart: () => void
  onTargetUnavailable: (step: TutorialStepId) => void
  onSkip: () => void
  onFinish: () => void
  page?: NavPage | 'advanced'
  provider?: boolean
  navigate?: (page: NavPage) => void
}

export function TutorialCoachmark({ active, index, scope, page, provider, navigate, onNext, onPrevious, onGoTo, onRestart, onTargetUnavailable, onSkip, onFinish }: TutorialCoachmarkProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const popup = useRef<HTMLElement>(null)
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null)
  const unavailableStep = useRef<TutorialStepId | null>(null)
  const step = TUTORIAL_STEPS[index]
  const target = step?.id === 'code' && page === 'provide' ? '#received-support-code, #provider-email' : step?.target
  useEffect(() => { if (active) heading.current?.focus({ preventScroll: true }) }, [active, index])
  useEffect(() => {
    const root = scope.current
    if (!active || !step || !root) return
    let highlighted: HTMLElement | null = null
    const syncHighlight = () => {
      const visibleTarget = target?.split(',').flatMap(selector =>
        Array.from(root.querySelectorAll<HTMLElement>(selector.trim()))
      ).find(candidate => !candidate.closest('[hidden]')) ?? null
      const targetElement = visibleTarget
      if (highlighted !== targetElement) {
        highlighted?.removeAttribute('data-tutorial-highlight')
        targetElement?.setAttribute('data-tutorial-highlight', '')
        const bounds = targetElement?.getBoundingClientRect()
        if (bounds && (bounds.bottom < 0 || bounds.top >= window.innerHeight)) {
          targetElement?.scrollIntoView({ block: 'nearest' })
        }
        highlighted = targetElement
      }
      const rect = targetElement?.getBoundingClientRect()
      const width = Math.min(352, window.innerWidth - 24)
      const height = popup.current?.offsetHeight || 260
      const clamp = (value: number, limit: number) => Math.round(Math.max(12, Math.min(value, limit)))
      let next: typeof anchor = null
      if (rect && rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0) {
        const left = clamp(rect.left, window.innerWidth - width - 12)
        const top = clamp(rect.top, window.innerHeight - height - 12)
        if (rect.right + width + 24 <= window.innerWidth) next = { left: Math.round(rect.right + 12), top }
        else if (rect.left >= width + 24) next = { left: Math.round(rect.left - width - 12), top }
        else if (rect.bottom + height + 24 <= window.innerHeight) next = { left, top: Math.round(rect.bottom + 12) }
        else if (rect.top >= height + 24) next = { left, top: Math.round(rect.top - height - 12) }
      }
      setAnchor(previous => previous?.left === next?.left && previous?.top === next?.top ? previous : next)
      if (targetElement) unavailableStep.current = null
      else if (unavailableStep.current !== step.id) {
        unavailableStep.current = step.id
        onTargetUnavailable(step.id)
      }
    }
    syncHighlight()
    const observer = new MutationObserver(syncHighlight)
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] })
    window.addEventListener('resize', syncHighlight)
    window.addEventListener('scroll', syncHighlight, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', syncHighlight)
      window.removeEventListener('scroll', syncHighlight, true)
      highlighted?.removeAttribute('data-tutorial-highlight')
    }
  }, [active, step, target, page, scope, onTargetUnavailable])
  if (!active || !step) return null
  const last = index === TUTORIAL_STEPS.length - 1
  return createPortal(
    <section ref={popup} className="domus-coachmark domus-motion-enter p-4" role="dialog" aria-label="Tutorial guiado" style={anchor ? { ...anchor, right: 'auto', bottom: 'auto', maxHeight: `calc(100dvh - ${anchor.top + 12}px)` } : undefined} onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onSkip()
        return
      }
      if (event.repeat || (event.target instanceof HTMLElement && event.target.closest('button, summary, input, select, textarea, a, [contenteditable]'))) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (last) onFinish()
        else onNext()
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault()
        if (event.key === 'ArrowLeft') onPrevious()
        else if (event.key === 'ArrowRight') onNext()
        else onGoTo(event.key === 'Home' ? 0 : TUTORIAL_STEPS.length - 1)
      }
    }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="domus-coachmark__step">Passo {index + 1} de {TUTORIAL_STEPS.length}</p>
          <h2 ref={heading} tabIndex={-1} className="mt-2 rounded text-xl font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{step.title}</h2>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onSkip}>Fechar</Button>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-domus-border/60" aria-hidden="true">
        <div className="h-full rounded-full bg-domus-accent" style={{ width: `${(index + 1) / TUTORIAL_STEPS.length * 100}%` }} />
      </div>
      <p className="mt-2 text-sm leading-6 text-domus-muted">{step.id === 'code' && page === 'provide'
        ? 'Entre como prestador. Depois, cole o link ou código enviado pela pessoa atendida.'
        : step.instruction}</p>
      {step.id === 'navigation' && navigate && <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => { navigate('receive'); onNext() }}>Receber suporte</Button>
        {provider && <Button type="button" size="sm" variant="outline" onClick={() => { navigate('provide'); onNext() }}>Prestar suporte</Button>}
      </div>}
      {step.id === 'decision' && navigate && page !== 'requests' && <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => navigate('requests')}>Abrir Pedidos recebidos</Button>}
      {step.id === 'decision' && page === 'requests' && <p className="mt-2 text-sm">A ação Revisar pedido aparece quando um prestador solicita acesso.</p>}
      <details className="mt-3 text-xs leading-5 text-domus-muted">
        <summary className="w-fit cursor-pointer rounded font-semibold focus-visible:outline focus-visible:outline-domus-cyan">Todos os passos</summary>
        <ol className="mt-1 space-y-1">
          {TUTORIAL_STEPS.map((item, itemIndex) => (
            <li key={item.id}>
              <Button type="button" variant={itemIndex === index ? 'secondary' : 'ghost'} size="sm" aria-current={itemIndex === index ? 'step' : undefined} onClick={() => onGoTo(itemIndex)}>
                {itemIndex + 1}. {item.title}
              </Button>
            </li>
          ))}
        </ol>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="domus-control" disabled={index === 0} onClick={onPrevious}>Anterior</Button>
        <Button type="button" size="sm" className="domus-control" title={last ? 'Pressione Enter no texto do tutorial para concluir.' : 'Pressione Enter no texto do tutorial para avançar.'} onClick={last ? onFinish : onNext}>{last ? 'Concluir' : 'Próximo'}</Button>
        {index > 0 && <Button type="button" size="sm" variant="ghost" className="domus-control" onClick={onRestart}>Reiniciar tutorial</Button>}
      </div>
      <p className="mt-2 text-xs text-domus-muted">Com o título em foco, use ← e → para navegar, Home e End para saltar e Esc para fechar.</p>
    </section>,
    document.body,
  )
}
