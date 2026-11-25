import { useCallback, useEffect, useRef, useState } from 'react'
import { clearTutorialProgress, lastTutorialStep, saveTutorialStep } from '../services/tutorialProgress'
import { TUTORIAL_STEPS, type TutorialState } from '../types/tutorial'
import type { UiAction, UiOutcome } from '../types/uiEvents'

type TutorialEvent = (action: UiAction, outcome: UiOutcome, detail?: Record<string, string | number | boolean | null>) => void

export function useTutorial(onEvent?: TutorialEvent) {
  const [state, setState] = useState<TutorialState>({ active: false, index: 0, trigger: null })
  const focused = useRef(false)

  const start = useCallback((trigger: HTMLElement | null) => {
    const saved = lastTutorialStep()
    const index = saved >= 0 && saved < TUTORIAL_STEPS.length - 1 ? saved : 0
    setState({ active: true, index, trigger })
    focused.current = false
    onEvent?.('tutorial_start', 'started', { step: TUTORIAL_STEPS[index].id })
  }, [onEvent])

  const goTo = useCallback((index: number) => {
    setState(current => ({ ...current, index: Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index)) }))
    focused.current = false
  }, [])

  const next = useCallback(() => {
    const index = Math.min(state.index + 1, TUTORIAL_STEPS.length - 1)
    saveTutorialStep(TUTORIAL_STEPS[index].id)
    if (index === TUTORIAL_STEPS.length - 1) clearTutorialProgress()
    focused.current = false
    setState(current => {
      if (index > current.index) onEvent?.('tutorial_step', 'succeeded', { step: TUTORIAL_STEPS[index].id })
      return { ...current, index }
    })
  }, [state.index, onEvent])

  const previous = useCallback(() => goTo(state.index - 1), [goTo, state.index])

  const close = useCallback((resetIndex: boolean) => {
    setState(current => {
      current.trigger?.focus({ preventScroll: true })
      return { ...current, active: false, index: resetIndex ? 0 : current.index }
    })
    focused.current = false
  }, [])

  const skip = useCallback(() => {
    onEvent?.('tutorial_skip', 'cancelled', { step: TUTORIAL_STEPS[state.index].id })
    close(false)
  }, [close, onEvent, state.index])

  const finish = useCallback(() => {
    clearTutorialProgress()
    onEvent?.('tutorial_finish', 'succeeded', { step: TUTORIAL_STEPS[state.index].id })
    close(true)
  }, [close, onEvent, state.index])

  useEffect(() => {
    if (!state.active) return
    const target = document.querySelector<HTMLElement>(TUTORIAL_STEPS[state.index].target)
    target?.classList.add('domus-coachmark__ring')
    if (focused.current) return () => target?.classList.remove('domus-coachmark__ring')
    const timer = window.setTimeout(() => {
      target?.focus({ preventScroll: true })
      focused.current = true
    }, 30)
    return () => {
      window.clearTimeout(timer)
      target?.classList.remove('domus-coachmark__ring')
    }
  }, [state.active, state.index])

  return { state, start, next, previous, goTo, skip, finish }
}
