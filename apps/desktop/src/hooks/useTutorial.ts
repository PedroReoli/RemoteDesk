import { useCallback, useEffect, useRef, useState } from 'react'
import { clearTutorialProgress, lastTutorialStep, saveTutorialStep } from '../services/tutorialProgress'
import { TUTORIAL_STEPS, type TutorialState } from '../types/tutorial'

export function useTutorial() {
  const [state, setState] = useState<TutorialState>({ active: false, index: 0, trigger: null })
  const focused = useRef(false)

  const start = useCallback((trigger: HTMLElement | null) => {
    const saved = lastTutorialStep()
    setState({ active: true, index: saved >= 0 && saved < TUTORIAL_STEPS.length - 1 ? saved : 0, trigger })
    focused.current = false
  }, [])

  const goTo = useCallback((index: number) => {
    setState(current => ({ ...current, index: Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index)) }))
    focused.current = false
  }, [])

  const next = useCallback(() => {
    setState(current => {
      const index = Math.min(current.index + 1, TUTORIAL_STEPS.length - 1)
      saveTutorialStep(TUTORIAL_STEPS[index].id)
      if (index === TUTORIAL_STEPS.length - 1) clearTutorialProgress()
      focused.current = false
      return { ...current, index }
    })
  }, [])

  const previous = useCallback(() => goTo(state.index - 1), [goTo, state.index])

  const close = useCallback((resetIndex: boolean) => {
    setState(current => {
      current.trigger?.focus({ preventScroll: true })
      return { ...current, active: false, index: resetIndex ? 0 : current.index }
    })
    focused.current = false
  }, [])

  const skip = useCallback(() => close(false), [close])

  const finish = useCallback(() => {
    clearTutorialProgress()
    close(true)
  }, [close])

  useEffect(() => {
    if (!state.active || focused.current) return
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(TUTORIAL_STEPS[state.index].target)
      target?.focus({ preventScroll: true })
      focused.current = true
    }, 30)
    return () => window.clearTimeout(timer)
  }, [state.active, state.index])

  return { state, start, next, previous, goTo, skip, finish }
}
