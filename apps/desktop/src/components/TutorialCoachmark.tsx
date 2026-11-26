import { useEffect, useRef, type RefObject } from 'react'
import { Button } from './ui/button'
import { cn } from '../lib/utils'
import { TUTORIAL_STEPS, type TutorialStepId } from '../types/tutorial'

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
}

export function TutorialCoachmark({ active, index, scope, onNext, onPrevious, onGoTo, onRestart, onTargetUnavailable, onSkip, onFinish }: TutorialCoachmarkProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const unavailableStep = useRef<TutorialStepId | null>(null)
  const step = TUTORIAL_STEPS[index]
  useEffect(() => { if (active) heading.current?.focus({ preventScroll: true }) }, [active, index])
  useEffect(() => {
    const root = scope.current
    if (!active || !step || !root) return
    let highlighted: HTMLElement | null = null
    const syncHighlight = () => {
      const candidate = root.querySelector<HTMLElement>(step.target)
      const target = candidate?.closest('[hidden]') ? null : candidate
      if (highlighted !== target) {
        highlighted?.removeAttribute('data-tutorial-highlight')
        target?.setAttribute('data-tutorial-highlight', '')
        highlighted = target
      }
      if (target) unavailableStep.current = null
      else if (unavailableStep.current !== step.id) {
        unavailableStep.current = step.id
        onTargetUnavailable(step.id)
      }
    }
    syncHighlight()
    const observer = new MutationObserver(syncHighlight)
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] })
    return () => {
      observer.disconnect()
      highlighted?.removeAttribute('data-tutorial-highlight')
    }
  }, [active, step, scope, onTargetUnavailable])
  if (!active || !step) return null
  const last = index === TUTORIAL_STEPS.length - 1
  return (
    <section className="domus-coachmark domus-motion-enter p-4" aria-label="Tutorial guiado" onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onSkip()
      }
    }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-domus-accent">Passo {index + 1} de {TUTORIAL_STEPS.length}</p>
          <h2 ref={heading} tabIndex={-1} className="rounded text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{step.title}</h2>
        </div>
        <button type="button" className="domus-control rounded px-2 py-1 text-xs text-domus-muted" onClick={onSkip}>Pular</button>
      </div>
      <p className="mt-2 text-xs leading-5 text-domus-muted">{step.instruction}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="domus-control" disabled={index === 0} onClick={onPrevious}>Anterior</Button>
        <Button type="button" size="sm" className="domus-control" onClick={last ? onFinish : onNext}>{last ? 'Concluir' : 'Próximo'}</Button>
        {index > 0 && <Button type="button" size="sm" variant="ghost" className="domus-control" onClick={onRestart}>Reiniciar tutorial</Button>}
        <div className="ml-auto flex gap-1" aria-label="Escolher passo">
          {TUTORIAL_STEPS.map((item, itemIndex) => (
            <button
              key={item.id}
              type="button"
              className={cn('domus-control grid size-6 place-items-center rounded-full', itemIndex === index ? 'bg-domus-accent text-domus-paper' : 'text-domus-muted')}
              aria-label={`Ir para o passo ${itemIndex + 1}: ${item.title}`}
              aria-current={itemIndex === index ? 'step' : undefined}
              onClick={() => onGoTo(itemIndex)}
            >{itemIndex + 1}</button>
          ))}
        </div>
      </div>
    </section>
  )
}
