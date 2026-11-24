import { useEffect, useRef } from 'react'
import { Button } from './ui/button'
import { TUTORIAL_STEPS } from '../types/tutorial'

export interface TutorialCoachmarkProps {
  active: boolean
  index: number
  onNext: () => void
  onPrevious: () => void
  onGoTo: (index: number) => void
  onSkip: () => void
  onFinish: () => void
}

export function TutorialCoachmark({ active, index, onNext, onPrevious, onGoTo, onSkip, onFinish }: TutorialCoachmarkProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const step = TUTORIAL_STEPS[index]
  useEffect(() => { if (active) heading.current?.focus() }, [active, index])
  if (!active || !step) return null
  const last = index === TUTORIAL_STEPS.length - 1
  return (
    <section className="domus-coachmark domus-motion-enter p-4" role="region" aria-label="Tutorial guiado" aria-live="polite">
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
        <div className="ml-auto flex gap-1" aria-label="Escolher passo">
          {TUTORIAL_STEPS.map((item, itemIndex) => (
            <button
              key={item.id}
              type="button"
              className="domus-control size-2 rounded-full bg-domus-border aria-current:bg-domus-accent"
              aria-label={`Ir para o passo ${itemIndex + 1}: ${item.title}`}
              aria-current={itemIndex === index ? 'step' : undefined}
              onClick={() => onGoTo(itemIndex)}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
