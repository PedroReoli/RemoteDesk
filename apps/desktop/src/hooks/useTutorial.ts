import { useCallback, useState } from 'react'
import { clearTutorialProgress, lastTutorialStep, saveTutorialStep } from '../services/tutorialProgress'
import { TUTORIAL_STEPS, type TutorialState, type TutorialStepId } from '../types/tutorial'
import type { UiAction, UiOutcome } from '../types/uiEvents'

type TutorialEvent = (action: UiAction, outcome: UiOutcome, detail?: Record<string, string | number | boolean | null>) => void

export function useTutorial(onEvent?: TutorialEvent) {
  const [state, setState] = useState<TutorialState>({ active: false, index: 0, trigger: null })

  const start = useCallback((trigger: HTMLElement | null) => {
    const saved = lastTutorialStep()
    const index = saved >= 0 ? saved : 0
    setState({ active: true, index, trigger })
    onEvent?.('tutorial_start', 'started', { step: TUTORIAL_STEPS[index].id })
  }, [onEvent])

  const goTo = useCallback((index: number) => {
    const nextIndex = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index))
    if (!state.active || nextIndex === state.index) return
    const step = TUTORIAL_STEPS[nextIndex]
    saveTutorialStep(step.id)
    setState(current => ({ ...current, index: nextIndex }))
    onEvent?.('tutorial_step', 'succeeded', { step: step.id })
  }, [state.active, state.index, onEvent])

  const next = useCallback(() => goTo(state.index + 1), [goTo, state.index])

  const previous = useCallback(() => goTo(state.index - 1), [goTo, state.index])

  const restart = useCallback(() => {
    clearTutorialProgress()
    setState(current => ({ ...current, index: 0 }))
    onEvent?.('tutorial_restart', 'started', { step: TUTORIAL_STEPS[0].id })
  }, [onEvent])

  const targetUnavailable = useCallback((step: TutorialStepId) => {
    onEvent?.('tutorial_step', 'failed', { step, reason: 'target_unavailable' })
  }, [onEvent])

  const close = useCallback((resetIndex: boolean) => {
    state.trigger?.focus({ preventScroll: true })
    setState(current => ({ active: false, index: resetIndex ? 0 : current.index, trigger: null }))
  }, [state.trigger])

  const skip = useCallback(() => {
    onEvent?.('tutorial_skip', 'cancelled', { step: TUTORIAL_STEPS[state.index].id })
    close(false)
  }, [close, onEvent, state.index])

  const finish = useCallback(() => {
    clearTutorialProgress()
    onEvent?.('tutorial_finish', 'succeeded', { step: TUTORIAL_STEPS[state.index].id })
    close(true)
  }, [close, onEvent, state.index])

  const dismissOnNavigation = useCallback(() => {
    setState(current => current.active ? { ...current, active: false, trigger: null } : current)
  }, [])

  return { state, start, next, previous, goTo, restart, targetUnavailable, skip, finish, dismissOnNavigation }
}
