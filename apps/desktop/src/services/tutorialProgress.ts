import { TUTORIAL_STEPS, type TutorialStepId } from '../types/tutorial'

export const TUTORIAL_STORAGE_KEY = 'remotedesk.tutorialProgress'

function storage(): Storage | null {
  try { return window.localStorage } catch { return null }
}

export function lastTutorialStep(): number {
  try {
    const raw = storage()?.getItem(TUTORIAL_STORAGE_KEY)
    return TUTORIAL_STEPS.findIndex(step => step.id === raw)
  } catch {
    return -1
  }
}

export function saveTutorialStep(id: TutorialStepId): void {
  try { storage()?.setItem(TUTORIAL_STORAGE_KEY, id) } catch { /* Preferences remain in memory. */ }
}

export function clearTutorialProgress(): void {
  try { storage()?.removeItem(TUTORIAL_STORAGE_KEY) } catch { /* Preferences remain in memory. */ }
}
