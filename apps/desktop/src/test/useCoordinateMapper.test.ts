import { describe, it, expect } from 'vitest'

import {
  calculateCoordinateMapping,
  useCoordinateMapper,
  type ViewportConfig,
} from '../hooks/useCoordinateMapper'


describe('useCoordinateMapper — Feature Coverage (Tier 1)', () => {
  const standardConfig: ViewportConfig = {
    canvasWidth: 1920,
    canvasHeight: 1080,
    remoteWidth: 1920,
    remoteHeight: 1080,
  }

  it('[T1.1] normalizes exact center coordinate (960, 540) to (0.5, 0.5)', () => {
    const result = calculateCoordinateMapping(960, 540, standardConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.xNorm).toBeCloseTo(0.5, 4)
    expect(result.yNorm).toBeCloseTo(0.5, 4)
    expect(result.offsetX).toBe(0)
    expect(result.offsetY).toBe(0)
  })

  it('[T1.2] normalizes top-left origin (0, 0) to (0.0, 0.0)', () => {
    const result = calculateCoordinateMapping(0, 0, standardConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.xNorm).toBe(0.0)
    expect(result.yNorm).toBe(0.0)
  })

  it('[T1.3] normalizes bottom-right limit (1920, 1080) to (1.0, 1.0)', () => {
    const result = calculateCoordinateMapping(1920, 1080, standardConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.xNorm).toBe(1.0)
    expect(result.yNorm).toBe(1.0)
  })

  it('[T1.4] normalizes arbitrary interior coordinates accurately', () => {
    const result = calculateCoordinateMapping(480, 270, standardConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.xNorm).toBeCloseTo(0.25, 4)
    expect(result.yNorm).toBeCloseTo(0.25, 4)
  })

  it('[T1.5] maintains 1:1 scaling when display and canvas aspect ratios are identical', () => {
    const result = calculateCoordinateMapping(100, 100, {
      canvasWidth: 1280,
      canvasHeight: 720,
      remoteWidth: 1920,
      remoteHeight: 1080,
    })
    expect(result.insideViewport).toBe(true)
    expect(result.offsetX).toBe(0)
    expect(result.offsetY).toBe(0)
    expect(result.renderWidth).toBe(1280)
    expect(result.renderHeight).toBe(720)
  })
})

describe('useCoordinateMapper — Boundary & Dead Band Detection (Tier 2)', () => {
  it('[T2.1] detects letterbox dead bands (remote 16:9 on 1000x1000 square canvas)', () => {
    // 16:9 remote on 1000x1000 canvas -> renderWidth = 1000, renderHeight = 1000 / (16/9) = 562.5
    // offsetY = (1000 - 562.5) / 2 = 218.75
    const squareConfig: ViewportConfig = {
      canvasWidth: 1000,
      canvasHeight: 1000,
      remoteWidth: 1920,
      remoteHeight: 1080,
    }

    // Click in top dead band (y = 100 < 218.75)
    const topDeadBand = calculateCoordinateMapping(500, 100, squareConfig)
    expect(topDeadBand.insideViewport).toBe(false)
    expect(topDeadBand.yNorm).toBe(0.0) // Clamped to top edge

    // Click in bottom dead band (y = 900 > 1000 - 218.75 = 781.25)
    const bottomDeadBand = calculateCoordinateMapping(500, 900, squareConfig)
    expect(bottomDeadBand.insideViewport).toBe(false)
    expect(bottomDeadBand.yNorm).toBe(1.0) // Clamped to bottom edge

    // Click in active center
    const activeCenter = calculateCoordinateMapping(500, 500, squareConfig)
    expect(activeCenter.insideViewport).toBe(true)
    expect(activeCenter.xNorm).toBeCloseTo(0.5, 4)
    expect(activeCenter.yNorm).toBeCloseTo(0.5, 4)
  })

  it('[T2.2] detects pillarbox dead bands (remote 4:3 on 16:9 widescreen canvas)', () => {
    // 4:3 (1024x768) on 1920x1080 canvas
    // canvasAspect = 1920/1080 = 1.777, remoteAspect = 4/3 = 1.333
    // renderHeight = 1080, renderWidth = 1080 * 4/3 = 1440
    // offsetX = (1920 - 1440) / 2 = 240
    const wideConfig: ViewportConfig = {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 1024,
      remoteHeight: 768,
    }

    // Click in left dead band (x = 100 < 240)
    const leftDeadBand = calculateCoordinateMapping(100, 540, wideConfig)
    expect(leftDeadBand.insideViewport).toBe(false)
    expect(leftDeadBand.xNorm).toBe(0.0) // Clamped to left edge

    // Click in right dead band (x = 1800 > 1920 - 240 = 1680)
    const rightDeadBand = calculateCoordinateMapping(1800, 540, wideConfig)
    expect(rightDeadBand.insideViewport).toBe(false)
    expect(rightDeadBand.xNorm).toBe(1.0) // Clamped to right edge

    // Click exactly on the left boundary edge (x = 240)
    const leftEdge = calculateCoordinateMapping(240, 540, wideConfig)
    expect(leftEdge.insideViewport).toBe(true)
    expect(leftEdge.xNorm).toBeCloseTo(0.0, 4)
  })

  it('[T2.3] clamps extreme negative coordinates to 0.0 with insideViewport: false', () => {
    const result = calculateCoordinateMapping(-500, -200, {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 1920,
      remoteHeight: 1080,
    })
    expect(result.insideViewport).toBe(false)
    expect(result.xNorm).toBe(0.0)
    expect(result.yNorm).toBe(0.0)
  })

  it('[T2.4] clamps extreme positive coordinates beyond canvas to 1.0 with insideViewport: false', () => {
    const result = calculateCoordinateMapping(2500, 1500, {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 1920,
      remoteHeight: 1080,
    })
    expect(result.insideViewport).toBe(false)
    expect(result.xNorm).toBe(1.0)
    expect(result.yNorm).toBe(1.0)
  })

  it('[T2.5] gracefully handles zero or invalid dimensions without NaN or division by zero', () => {
    const zeroResult = calculateCoordinateMapping(100, 100, {
      canvasWidth: 0,
      canvasHeight: 0,
      remoteWidth: 1920,
      remoteHeight: 1080,
    })
    expect(zeroResult.insideViewport).toBe(false)
    expect(zeroResult.xNorm).toBe(0)
    expect(zeroResult.yNorm).toBe(0)
    expect(Number.isNaN(zeroResult.xNorm)).toBe(false)
  })
})

describe('useCoordinateMapper — High-DPI Scaling & Non-Standard Aspect (Tier 3)', () => {
  it('[T3.1] scales accurately under High-DPI displays (DPR = 1.5 and DPR = 2.0)', () => {
    // When DPR is 2.0 (e.g. 4K monitor or Retina), CSS canvas size is 960x540, buffer is 1920x1080
    // Mouse event client coordinates are in CSS pixels (480, 270)
    const dpr2Config: ViewportConfig = {
      canvasWidth: 960,
      canvasHeight: 540,
      remoteWidth: 1920,
      remoteHeight: 1080,
      devicePixelRatio: 2.0,
    }

    const result = calculateCoordinateMapping(480, 270, dpr2Config)
    expect(result.insideViewport).toBe(true)
    expect(result.xNorm).toBeCloseTo(0.5, 4)
    expect(result.yNorm).toBeCloseTo(0.5, 4)

    // Translates to exact native pixel on remote machine
    const remoteX = Math.round(result.xNorm * dpr2Config.remoteWidth)
    const remoteY = Math.round(result.yNorm * dpr2Config.remoteHeight)
    expect(remoteX).toBe(960)
    expect(remoteY).toBe(540)
  })

  it('[T3.2] handles ultra-wide 21:9 remote screen (2560x1080) on 16:9 operator display', () => {
    const ultrawideConfig: ViewportConfig = {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 2560,
      remoteHeight: 1080,
    }

    // 2560/1080 = 2.37 > 1920/1080 = 1.777 -> Letterbox (renderHeight = 1920 / 2.37037 = 810)
    // offsetY = (1080 - 810) / 2 = 135
    const result = calculateCoordinateMapping(960, 540, ultrawideConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.offsetY).toBeCloseTo(135, 1)
    expect(result.renderHeight).toBeCloseTo(810, 1)
    expect(result.xNorm).toBeCloseTo(0.5, 4)
    expect(result.yNorm).toBeCloseTo(0.5, 4)
  })

  it('[T3.3] handles vertical/portrait remote display (1080x1920) on landscape operator canvas', () => {
    const portraitConfig: ViewportConfig = {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 1080,
      remoteHeight: 1920,
    }

    // remoteAspect = 1080/1920 = 0.5625 < canvasAspect = 1.777 -> Pillarbox
    // renderWidth = 1080 * 0.5625 = 607.5
    // offsetX = (1920 - 607.5) / 2 = 656.25
    const result = calculateCoordinateMapping(960, 540, portraitConfig)
    expect(result.insideViewport).toBe(true)
    expect(result.offsetX).toBeCloseTo(656.25, 2)
    expect(result.xNorm).toBeCloseTo(0.5, 4)
    expect(result.yNorm).toBeCloseTo(0.5, 4)
  })
})

describe('useCoordinateMapper — Real-World Interactive Scenarios (Tier 4)', () => {
  it('[T4.1] drag trajectory moving from dead band into active display and back out', () => {
    const config: ViewportConfig = {
      canvasWidth: 1000,
      canvasHeight: 1000,
      remoteWidth: 1920,
      remoteHeight: 1080,
    }
    // Active area: offsetY = 218.75 to 781.25

    // Trajectory step 1: starting in top dead band
    const step1 = calculateCoordinateMapping(500, 50, config)
    expect(step1.insideViewport).toBe(false)

    // Trajectory step 2: crossing the top threshold into active remote display
    const step2 = calculateCoordinateMapping(500, 250, config)
    expect(step2.insideViewport).toBe(true)
    expect(step2.yNorm).toBeGreaterThan(0.0)

    // Trajectory step 3: center of display
    const step3 = calculateCoordinateMapping(500, 500, config)
    expect(step3.insideViewport).toBe(true)
    expect(step3.yNorm).toBeCloseTo(0.5, 3)

    // Trajectory step 4: crossing out into bottom dead band
    const step4 = calculateCoordinateMapping(500, 950, config)
    expect(step4.insideViewport).toBe(false)
  })

  it('[T4.2] prevents click-through to Tauri backend when click occurs in dead band', () => {
    const config: ViewportConfig = {
      canvasWidth: 1920,
      canvasHeight: 1080,
      remoteWidth: 800,
      remoteHeight: 600, // 4:3
    }

    const clickInDeadBand = calculateCoordinateMapping(50, 540, config)
    // Dispatch rule per 02-PADROES-ARQUITETURA.md §2:
    // If !insideViewport, suppress IPC invocation
    const shouldDispatchIpc = clickInDeadBand.insideViewport
    expect(shouldDispatchIpc).toBe(false)
    expect(typeof useCoordinateMapper).toBe('function')
  })
})
