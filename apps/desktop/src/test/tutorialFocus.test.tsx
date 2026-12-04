import { act, StrictMode, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TutorialCoachmark } from '../components/TutorialCoachmark'
import { useTutorial } from '../hooks/useTutorial'
import { clearTutorialProgress, lastTutorialStep } from '../services/tutorialProgress'
import { TUTORIAL_STEPS } from '../types/tutorial'

it('restores focus, resumes, restarts and completes all steps even when a target is unavailable', async () => {
  const onEvent = vi.fn()
  function Harness() {
    const tutorial = useTutorial(onEvent)
    const scope = useRef<HTMLDivElement>(null)
    const [showCode, setShowCode] = useState(false)
    return <div ref={scope}>
      <button id="start" onClick={event => tutorial.start(event.currentTarget)}>Abrir tutorial</button>
      <button onClick={() => setShowCode(true)}>Mostrar código</button>
      <nav className="domus-connection-switch" />
      <div hidden={!showCode}><button id="tutorial-code">Gerar código</button></div>
      <TutorialCoachmark
        active={tutorial.state.active}
        index={tutorial.state.index}
        scope={scope}
        onNext={tutorial.next}
        onPrevious={tutorial.previous}
        onGoTo={tutorial.goTo}
        onRestart={tutorial.restart}
        onTargetUnavailable={tutorial.targetUnavailable}
        onSkip={tutorial.skip}
        onFinish={tutorial.finish}
      />
    </div>
  }

  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = Array.from(document.body.querySelectorAll('button')).find(item => item.textContent === label)
    if (!button) throw new Error(`Botão ausente: ${label}`)
    await act(async () => button.click())
  }
  clearTutorialProgress()
  try {
    await act(async () => root.render(<StrictMode><Harness /></StrictMode>))
    await click('Abrir tutorial')
    expect(container.querySelector('nav[data-tutorial-highlight]')).not.toBeNull()
    expect(document.activeElement?.textContent).toBe('Escolha o caminho')
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(container.querySelector('[data-tutorial-highlight]')).toBeNull()
    expect(document.activeElement?.textContent).toBe('Código de uso único')
    expect(onEvent.mock.calls.filter(([action, outcome]) => action === 'tutorial_step' && outcome === 'failed'))
      .toEqual([['tutorial_step', 'failed', { step: 'code', reason: 'target_unavailable' }]])
    await click('Mostrar código')
    expect(container.querySelector('#tutorial-code[data-tutorial-highlight]')).not.toBeNull()
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.activeElement?.id).toBe('start')
    expect(document.body.querySelector('[aria-label="Tutorial guiado"]')).toBeNull()
    expect(container.querySelector('[data-tutorial-highlight]')).toBeNull()
    await click('Abrir tutorial')
    expect(document.activeElement?.textContent).toBe('Código de uso único')
    await click('Reiniciar tutorial')
    expect(document.activeElement?.textContent).toBe(TUTORIAL_STEPS[0].title)
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })))
    expect(document.activeElement?.textContent).toBe(TUTORIAL_STEPS.at(-1)?.title)
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
    expect(document.activeElement?.textContent).toBe(TUTORIAL_STEPS.at(-2)?.title)
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
    expect(document.activeElement?.textContent).toBe(TUTORIAL_STEPS[0].title)
    await click('Próximo')
    await click('Reiniciar tutorial')
    expect(lastTutorialStep()).toBe(-1)
    expect(onEvent).toHaveBeenCalledWith('tutorial_restart', 'started', { step: 'navigation' })
    for (const step of TUTORIAL_STEPS.slice(1)) {
      await click('Próximo')
      expect(document.activeElement?.textContent).toBe(step.title)
    }
    await click('Concluir')
    expect(document.activeElement?.id).toBe('start')
    expect(lastTutorialStep()).toBe(-1)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    clearTutorialProgress()
  }
})
