import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TutorialCoachmark } from '../components/TutorialCoachmark'
import { useTutorial } from '../hooks/useTutorial'
import { clearTutorialProgress } from '../services/tutorialProgress'

it('keeps keyboard focus in the current step when its target is unavailable and restores it on exit', async () => {
  const onEvent = vi.fn()
  function Harness() {
    const tutorial = useTutorial(onEvent)
    return <>
      <button id="start" onClick={event => tutorial.start(event.currentTarget)}>Abrir tutorial</button>
      <nav id="primary-navigation" />
      <div hidden><button id="tutorial-code">Gerar código</button></div>
      <TutorialCoachmark
        active={tutorial.state.active}
        index={tutorial.state.index}
        contextKey="receive"
        onNext={tutorial.next}
        onPrevious={tutorial.previous}
        onGoTo={tutorial.goTo}
        onSkip={tutorial.skip}
        onFinish={tutorial.finish}
      />
    </>
  }

  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = Array.from(container.querySelectorAll('button')).find(item => item.textContent === label)
    if (!button) throw new Error(`Botão ausente: ${label}`)
    await act(async () => button.click())
  }
  clearTutorialProgress()
  try {
    await act(async () => root.render(<StrictMode><Harness /></StrictMode>))
    await click('Abrir tutorial')
    expect(container.querySelector('nav')?.classList.contains('domus-coachmark__ring')).toBe(true)
    expect(document.activeElement?.textContent).toBe('Escolha o caminho')
    await click('Próximo')
    expect(container.querySelector('.domus-coachmark__ring')).toBeNull()
    expect(document.activeElement?.textContent).toBe('Código de uso único')
    expect(onEvent.mock.calls.filter(([action]) => action === 'tutorial_step')).toHaveLength(1)
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.activeElement?.id).toBe('start')
    expect(container.querySelector('[aria-label="Tutorial guiado"]')).toBeNull()
    await click('Abrir tutorial')
    expect(document.activeElement?.textContent).toBe('Código de uso único')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    clearTutorialProgress()
  }
})
