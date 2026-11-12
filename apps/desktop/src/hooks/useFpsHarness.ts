/**
 * FPS harness: coleta intervalos de frame (performance.now()) e reporta
 * média, p95 de intervalo e jank (frames > 2× o orçamento de 16.7ms).
 * Não inventa medição real: roda sobre frames reais recebidos via record().
 * Referência de budget: requestAnimationFrame / 60fps ≈ 16.7ms por frame.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
 */

export interface FpsSample {
  frames: number
  avgFps: number
  avgIntervalMs: number
  p95IntervalMs: number
  jankFrames: number
  jankRate: number
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, idx)]
}

export function summarizeFrameIntervals(intervalsMs: number[]): FpsSample {
  const frames = intervalsMs.length
  if (frames === 0) {
    return { frames: 0, avgFps: 0, avgIntervalMs: 0, p95IntervalMs: 0, jankFrames: 0, jankRate: 0 }
  }
  const sorted = [...intervalsMs].sort((a, b) => a - b)
  const sum = intervalsMs.reduce((a, b) => a + b, 0)
  const avg = sum / frames
  const p95 = percentile(sorted, 95)
  const jankFrames = intervalsMs.filter((ms) => ms > 2 * 16.7).length
  return {
    frames,
    avgFps: avg > 0 ? 1000 / avg : 0,
    avgIntervalMs: avg,
    p95IntervalMs: p95,
    jankFrames,
    jankRate: frames > 0 ? jankFrames / frames : 0,
  }
}

export function createFpsHarness(maxSamples = 240) {
  let last: number | null = null
  const intervals: number[] = []

  return {
    record(nowMs: number) {
      if (last !== null) {
        const dt = nowMs - last
        if (dt >= 0 && dt < 10_000) {
          intervals.push(dt)
          if (intervals.length > maxSamples) intervals.shift()
        }
      }
      last = nowMs
    },
    reset() {
      last = null
      intervals.length = 0
    },
    snapshot(): FpsSample {
      return summarizeFrameIntervals(intervals)
    },
    samples(): number[] {
      return [...intervals]
    },
  }
}

export type FpsHarness = ReturnType<typeof createFpsHarness>
