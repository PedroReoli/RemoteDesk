import { TUTORIAL_STEPS, type TutorialStepId } from '../types/tutorial'

export const TUTORIAL_STORAGE_KEY = 'remotedesk.tutorialProgress'

function storage(): Storage | null {
  try { return window.localStorage } catch { return null }
}

export function lastTutorialStep(): number {
  const raw = storage()?.getItem(TUTORIAL_STORAGE_KEY)
  if (!raw) return -1
  const index = TUTORIAL_STEPS.findIndex(step => step.id === (raw as TutorialStepId))
  return index
}

export function saveTutorialStep(id: TutorialStepId): void {
  try { storage()?.setItem(TUTORIAL_STORAGE_KEY, id) } catch { /* Preferences remain in memory. */ }
}

export function clearTutorialProgress(): void {
  try { storage()?.removeItem(TUTORIAL_STORAGE_KEY) } catch { /* Preferences remain in memory. */ }
}
