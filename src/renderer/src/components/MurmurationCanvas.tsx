import { useEffect, useRef } from 'react'
import type { Agent, AgentPresence } from '../../../shared/types'
import { hexToRgb } from '../lib/utils'

interface MurmurationCanvasProps {
  agents: Agent[]
  presence: Record<string, AgentPresence>
  intensity: number // 0..1
  hero?: boolean
  theme: 'dark' | 'light'
}

interface Boid {
  x: number
  y: number
  vx: number
  vy: number
  agentIndex: number
  size: number
}

const CELL_SIZE = 64

function sampleWordTargets(word: string, width: number, height: number, count: number): { x: number; y: number }[] {
  const off = document.createElement('canvas')
  const w = Math.max(320, Math.min(900, Math.floor(width * 0.72)))
  const h = Math.max(120, Math.floor(w * 0.26))
  off.width = w
  off.height = h
  const ctx = off.getContext('2d')
  if (!ctx) return []

  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const fontSize = Math.floor(h * 0.68)
  ctx.font = `700 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillText(word, w / 2, h / 2)

  const data = ctx.getImageData(0, 0, w, h).data
  const pts: { x: number; y: number }[] = []
  const step = 4
  const offsetX = (width - w) / 2
  const offsetY = height * 0.22 - h / 2

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const alpha = data[(y * w + x) * 4 + 3]
      if (alpha > 128) {
        pts.push({ x: offsetX + x, y: offsetY + y })
      }
    }
  }

  if (pts.length === 0) return []
  const result: { x: number; y: number }[] = []
  for (let i = 0; i < count; i++) {
    const pick = pts[Math.floor((i / count) * pts.length)]
    result.push(pick)
  }
  return result
}

export function MurmurationCanvas({
  agents,
  presence,
  intensity,
  hero = false,
  theme
}: MurmurationCanvasProps): React.JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const agentsRef = useRef(agents)
  const presenceRef = useRef(presence)
  const intensityRef = useRef(intensity)
  const themeRef = useRef(theme)

  agentsRef.current = agents
  presenceRef.current = presence
  intensityRef.current = intensity
  themeRef.current = theme

  // Render ONLY on Onboarding / empty state — never distract behind active chat text
  const enabled = hero && intensity > 0.01

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (reducedMotion.matches) return

    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = (): void => {
      width = window.innerWidth
      height = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    const boidCount = Math.round(180 + intensity * 160)
    const boids: Boid[] = Array.from({ length: boidCount }, (_, i) => {
      const angle = Math.random() * Math.PI * 2
      const speed = 0.6 + Math.random() * 0.9
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        agentIndex: i,
        size: 1.3 + Math.random() * 1.1
      }
    })

    let wordTargets = sampleWordTargets('murmur', width, height, boids.length)
    let heroFormedAt = performance.now()

    const onResize = (): void => {
      resize()
      wordTargets = sampleWordTargets('murmur', width, height, boids.length)
      heroFormedAt = performance.now()
    }
    window.addEventListener('resize', onResize)

    const grid = new Map<number, number[]>()
    let rafId: number | null = null
    let running = !document.hidden

    const step = (now: number): void => {
      if (!running) return

      const currentAgents = agentsRef.current
      const curIntensity = intensityRef.current
      const isLight = themeRef.current === 'light'

      const palette: [number, number, number][] =
        currentAgents.length > 0
          ? currentAgents.map((a) => hexToRgb(a.color))
          : [
              [212, 212, 216],
              [161, 161, 170],
              [228, 228, 231]
            ]

      ctx.clearRect(0, 0, width, height)

      grid.clear()
      const cols = Math.ceil(width / CELL_SIZE) + 1
      for (let i = 0; i < boids.length; i++) {
        const b = boids[i]
        const key = Math.floor(b.y / CELL_SIZE) * cols + Math.floor(b.x / CELL_SIZE)
        let bucket = grid.get(key)
        if (!bucket) {
          bucket = []
          grid.set(key, bucket)
        }
        bucket.push(i)
      }

      const heroPhase = ((now - heroFormedAt) % 9000) / 9000
      const heroAttract = heroPhase < 0.68

      for (let i = 0; i < boids.length; i++) {
        const b = boids[i]
        const groupIdx = b.agentIndex % palette.length
        const cx = Math.floor(b.x / CELL_SIZE)
        const cy = Math.floor(b.y / CELL_SIZE)

        let sepX = 0
        let sepY = 0
        let aliX = 0
        let aliY = 0
        let cohX = 0
        let cohY = 0
        let neighbors = 0

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const bucket = grid.get((cy + dy) * cols + (cx + dx))
            if (!bucket) continue
            const limit = Math.min(bucket.length, 8)
            for (let k = 0; k < limit; k++) {
              const j = bucket[k]
              if (j === i) continue
              const o = boids[j]
              const ddx = b.x - o.x
              const ddy = b.y - o.y
              const distSq = ddx * ddx + ddy * ddy
              if (distSq > 0 && distSq < 2400) {
                if (distSq < 340) {
                  sepX += ddx / distSq
                  sepY += ddy / distSq
                }
                aliX += o.vx
                aliY += o.vy
                cohX += o.x
                cohY += o.y
                neighbors += 1
              }
            }
          }
        }

        if (neighbors > 0) {
          aliX /= neighbors
          aliY /= neighbors
          cohX = cohX / neighbors - b.x
          cohY = cohY / neighbors - b.y
          b.vx += sepX * 0.7 + (aliX - b.vx) * 0.035 + cohX * 0.0005
          b.vy += sepY * 0.7 + (aliY - b.vy) * 0.035 + cohY * 0.0005
        }

        if (heroAttract && wordTargets[i]) {
          const target = wordTargets[i]
          b.vx += (target.x - b.x) * 0.0085
          b.vy += (target.y - b.y) * 0.0085
          b.vx *= 0.91
          b.vy *= 0.91
        } else {
          const t = now * 0.00045
          b.vx += Math.cos(t * 0.7 + groupIdx) * 0.012
          b.vy += Math.sin(t + groupIdx * 1.4 + b.y * 0.003) * 0.016
        }

        const maxSpeed = heroAttract ? 4.0 : 1.15
        const minSpeed = heroAttract ? 0.05 : 0.32
        const speed = Math.hypot(b.vx, b.vy) || 0.001
        if (speed > maxSpeed) {
          b.vx = (b.vx / speed) * maxSpeed
          b.vy = (b.vy / speed) * maxSpeed
        } else if (speed < minSpeed) {
          b.vx = (b.vx / speed) * minSpeed
          b.vy = (b.vy / speed) * minSpeed
        }

        b.x += b.vx
        b.y += b.vy

        const pad = 24
        if (b.x < -pad) b.x = width + pad
        else if (b.x > width + pad) b.x = -pad
        if (b.y < -pad) b.y = height + pad
        else if (b.y > height + pad) b.y = -pad

        const [r, g, bl]: [number, number, number] = isLight
          ? i % 2 === 0
            ? [113, 113, 122]
            : [82, 82, 91]
          : i % 2 === 0
            ? [212, 212, 216]
            : [161, 161, 170]
        const alpha = Math.min(0.6, (isLight ? 0.38 : 0.48) * Math.max(0.35, curIntensity))

        const angle = Math.atan2(b.vy, b.vx)
        const len = b.size * 3.2
        const wing = b.size * 1.3

        ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, ${alpha})`
        ctx.beginPath()
        ctx.moveTo(b.x + Math.cos(angle) * len, b.y + Math.sin(angle) * len)
        ctx.lineTo(b.x + Math.cos(angle + 2.45) * wing, b.y + Math.sin(angle + 2.45) * wing)
        ctx.lineTo(b.x + Math.cos(angle - 2.45) * wing, b.y + Math.sin(angle - 2.45) * wing)
        ctx.closePath()
        ctx.fill()
      }

      rafId = requestAnimationFrame(step)
    }

    const onVisibility = (): void => {
      if (document.hidden) {
        running = false
        if (rafId !== null) {
          cancelAnimationFrame(rafId)
          rafId = null
        }
      } else {
        running = true
        if (rafId === null) rafId = requestAnimationFrame(step)
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    if (running) rafId = requestAnimationFrame(step)

    return () => {
      running = false
      if (rafId !== null) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, intensity])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-85 transition-opacity duration-500"
    />
  )
}
