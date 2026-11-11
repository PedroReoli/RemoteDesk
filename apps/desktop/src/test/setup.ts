// Vitest test setup file for @remotedesk/desktop
// Set React act environment for Happy-DOM
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Mock HTMLCanvasElement 2D context for headless Happy-DOM environment
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = function (contextId: string) {
    if (contextId === '2d') {
      return {
        fillRect: () => {},
        clearRect: () => {},
        drawImage: () => {},
        fillStyle: '',
        strokeStyle: '',
        beginPath: () => {},
        stroke: () => {},
        fill: () => {},
      } as unknown as RenderingContext
    }
    return null
  } as any
}
