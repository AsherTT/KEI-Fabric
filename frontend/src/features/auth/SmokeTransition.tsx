import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'

type SmokeTransitionApi = {
  triggerLoginTransition: (navigate: () => void) => void
  cancelTransition: () => void
}

const SmokeTransitionContext = createContext<SmokeTransitionApi>({
  triggerLoginTransition: navigate => navigate(),
  cancelTransition: () => {},
})

export function useSmokeTransition() {
  return useContext(SmokeTransitionContext)
}

const VERTEX_SHADER = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`

// Mode 2: Morning Mist Gradient Reveal (Triple Domain-Warped 5-Octave FBM)
const MORNING_MIST_FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vUv;
  uniform float uProgress;
  uniform float uTime;
  uniform vec2 uRes;

  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
  }

  float gnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
    float b = dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 0.5 + 0.5;
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * gnoise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
    vec2 uv = vUv;
    vec2 p = uv * aspect;

    float flow = uProgress * 1.45 + uTime * 0.14;
    vec2 wind = vec2(-flow * 0.22, -flow * 0.50);

    float scale = 1.85;
    vec2 q = vec2(
      fbm(p * scale + wind + vec2(0.0, 0.0)),
      fbm(p * scale + wind + vec2(5.2, 1.3))
    );
    vec2 r = vec2(
      fbm(p * scale * 1.15 + 2.2 * q + wind * 0.7 + vec2(1.7, 9.2)),
      fbm(p * scale * 1.15 + 2.2 * q + wind * 0.7 + vec2(8.3, 2.8))
    );
    float smokeField = fbm(p * scale * 1.05 + 2.4 * r + wind * 0.45);
    float wisps = fbm(p * 4.2 + 1.8 * r - wind * 0.8);

    // Top-down sunlit mist clearing
    float sweep = 1.0 - uv.y * 0.72 + abs(uv.x - 0.5) * 0.28;

    float tIn = smoothstep(0.0, 0.48, uProgress);
    float tOut = smoothstep(0.42, 1.0, uProgress);

    float organic = smokeField * 0.72 + wisps * 0.28;

    float riseMask = smoothstep(
      sweep * 0.42 + (1.0 - organic) * 0.48 - 0.25,
      sweep * 0.42 + (1.0 - organic) * 0.48 + 0.35,
      tIn * 1.25
    );

    float clearMask = 1.0 - smoothstep(
      sweep * 0.36 + organic * 0.56 - 0.22,
      sweep * 0.36 + organic * 0.56 + 0.38,
      tOut * 1.32
    );

    float density = clamp(riseMask * clearMask, 0.0, 1.0);
    float cloudShape = smoothstep(0.18, 0.82, organic * 0.82 + density * 0.42);
    float alpha = clamp(density * (0.72 + 0.36 * cloudShape), 0.0, 0.985) * 0.94;

    float highlight = clamp(dot(normalize(r - 0.5 + 0.001), normalize(vec2(0.65, 0.76))) * 0.5 + 0.5, 0.0, 1.0);
    float rimWisp = smoothstep(0.48, 0.86, wisps) * (1.0 - density * 0.4);

    vec3 cShadow = vec3(0.84, 0.86, 0.90);
    vec3 cWarm   = vec3(0.968, 0.960, 0.948);
    vec3 cGlow   = vec3(0.996, 0.994, 0.990);
    vec3 cSage   = vec3(0.85, 0.90, 0.88);
    vec3 col = mix(cShadow, cWarm, smoothstep(0.15, 0.75, organic + highlight * 0.25));
    col = mix(col, cSage, q.y * 0.24);
    col = mix(col, cGlow, smoothstep(0.55, 0.95, highlight * 0.6 + rimWisp * 0.5));

    float grain = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.018;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col * alpha, alpha);
  }
`

const TRANSITION_DURATION_MS = 950

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

type ActiveGl = {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  program: WebGLProgram
  buffer: WebGLBuffer
  posLoc: number
  progressLoc: WebGLUniformLocation | null
  timeLoc: WebGLUniformLocation | null
  resLoc: WebGLUniformLocation | null
}

function createGlOverlay(): ActiveGl | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.dataset.smokeTransition = 'morning-mist'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:95;pointer-events:none;'
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true })
    if (!gl) return null
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, MORNING_MIST_FRAGMENT_SHADER)
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs)
      if (fs) gl.deleteShader(fs)
      return null
    }
    const program = gl.createProgram()
    if (!program) {
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      return null
    }
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      return null
    }
    const buffer = gl.createBuffer()
    if (!buffer) {
      gl.deleteProgram(program)
      return null
    }
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
    return {
      canvas,
      gl,
      program,
      buffer,
      posLoc: gl.getAttribLocation(program, 'aPos'),
      progressLoc: gl.getUniformLocation(program, 'uProgress'),
      timeLoc: gl.getUniformLocation(program, 'uTime'),
      resLoc: gl.getUniformLocation(program, 'uRes'),
    }
  } catch {
    return null
  }
}

function captureLoginGhost(): HTMLDivElement | null {
  const entry = document.querySelector<HTMLElement>('.access-entry')
  if (!entry) return null
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  host.style.cssText = 'position:fixed;inset:0;z-index:90;pointer-events:none;overflow:hidden;will-change:opacity,transform,filter;'
  const shadow = host.attachShadow({ mode: 'closed' })
  for (const style of document.querySelectorAll('link[rel="stylesheet"],style[data-vite-dev-id]')) {
    shadow.append(style.cloneNode(true))
  }
  const freeze = document.createElement('style')
  freeze.textContent = '.access-entry,.access-entry *{animation:none!important;transition:none!important;pointer-events:none!important;}'
  const clone = entry.cloneNode(true) as HTMLElement
  // Strip any input values from the visual snapshot for strict credential hygiene.
  for (const input of clone.querySelectorAll<HTMLInputElement>('input')) {
    input.value = ''
    input.removeAttribute('value')
  }
  shadow.append(freeze, clone)
  return host
}

function resetStageStyles(stage: HTMLElement | null) {
  if (!stage) return
  stage.style.opacity = ''
  stage.style.filter = ''
  stage.style.transform = ''
  stage.style.willChange = ''
}

export function SmokeTransitionProvider({ children }: { children: ReactNode }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const cancelTransition = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null
  }, [])

  useEffect(() => {
    window.addEventListener('pagehide', cancelTransition)
    return () => {
      window.removeEventListener('pagehide', cancelTransition)
      cancelTransition()
    }
  }, [cancelTransition])

  const triggerLoginTransition = useCallback((navigate: () => void) => {
    cancelTransition()
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      navigate()
      return
    }
    const overlay = createGlOverlay()
    if (!overlay) {
      navigate()
      return
    }

    const ghost = captureLoginGhost()
    const stage = stageRef.current
    let rafId = 0
    let cleaned = false

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      overlay.canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr))
      overlay.canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr))
      overlay.gl.viewport(0, 0, overlay.canvas.width, overlay.canvas.height)
    }

    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      if (rafId) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
      delete document.documentElement.dataset.smokeTransition
      resetStageStyles(stage)
      ghost?.remove()
      try {
        overlay.gl.clearColor(0, 0, 0, 0)
        overlay.gl.clear(overlay.gl.COLOR_BUFFER_BIT)
        overlay.gl.deleteBuffer(overlay.buffer)
        overlay.gl.deleteProgram(overlay.program)
        overlay.gl.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {
        // Context cleanup failure is non-fatal.
      }
      overlay.canvas.remove()
      if (cleanupRef.current === cleanup) cleanupRef.current = null
    }
    cleanupRef.current = cleanup

    if (ghost) document.body.append(ghost)
    document.body.append(overlay.canvas)
    document.documentElement.dataset.smokeTransition = 'active'
    window.addEventListener('resize', resize)
    resize()

    if (stage) {
      stage.style.willChange = 'opacity, transform, filter'
      stage.style.opacity = '0.01'
      stage.style.filter = 'blur(8px)'
      stage.style.transform = 'scale(1.016)'
    }

    // Navigate immediately so Portal mounts behind the rising morning mist.
    navigate()

    const start = performance.now()
    const tick = (now: number) => {
      if (cleaned) return
      const elapsed = now - start
      const p = Math.min(1, elapsed / TRANSITION_DURATION_MS)

      overlay.gl.clearColor(0, 0, 0, 0)
      overlay.gl.clear(overlay.gl.COLOR_BUFFER_BIT)
      overlay.gl.useProgram(overlay.program)
      overlay.gl.bindBuffer(overlay.gl.ARRAY_BUFFER, overlay.buffer)
      overlay.gl.enableVertexAttribArray(overlay.posLoc)
      overlay.gl.vertexAttribPointer(overlay.posLoc, 2, overlay.gl.FLOAT, false, 0, 0)
      overlay.gl.uniform1f(overlay.progressLoc, p)
      overlay.gl.uniform1f(overlay.timeLoc, elapsed * 0.001)
      overlay.gl.uniform2f(overlay.resLoc, overlay.canvas.width, overlay.canvas.height)
      overlay.gl.drawArrays(overlay.gl.TRIANGLES, 0, 6)

      if (ghost) {
        if (p >= 0.5) {
          ghost.remove()
        } else {
          const loginFade = 1 - smoothstep(0.1, 0.48, p)
          const loginBlur = smoothstep(0.06, 0.46, p) * 10
          const loginScale = 1 - smoothstep(0.06, 0.48, p) * 0.016
          ghost.style.opacity = String(loginFade)
          ghost.style.filter = `blur(${loginBlur.toFixed(2)}px)`
          ghost.style.transform = `scale(${loginScale.toFixed(4)})`
        }
      }

      if (stage) {
        const portalReveal = Math.max(0.01, smoothstep(0.34, 0.82, p))
        const portalBlur = (1 - smoothstep(0.42, 0.88, p)) * 8
        const portalScale = 1 + (1 - smoothstep(0.36, 0.9, p)) * 0.016
        stage.style.opacity = String(portalReveal)
        stage.style.filter = `blur(${portalBlur.toFixed(2)}px)`
        stage.style.transform = `scale(${portalScale.toFixed(4)})`
      }

      if (p < 1) {
        rafId = requestAnimationFrame(tick)
      } else {
        cleanup()
      }
    }

    rafId = requestAnimationFrame(tick)
  }, [cancelTransition])

  return (
    <SmokeTransitionContext.Provider value={{ triggerLoginTransition, cancelTransition }}>
      <div id="kei-spa-stage" ref={stageRef}>
        {children}
      </div>
    </SmokeTransitionContext.Provider>
  )
}
