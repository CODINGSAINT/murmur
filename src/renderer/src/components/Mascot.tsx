import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import type { MascotKind } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import muri from '../assets/mascots/muri.png'
import pip from '../assets/mascots/pip.png'
import fold from '../assets/mascots/fold.png'

const ASSETS = { muri, pip, fold }

export function Mascot({
  kind,
  size = 40,
  active = false
}: {
  kind?: MascotKind
  size?: number
  active?: boolean
}): React.JSX.Element {
  const settings = useMurmurStore((s) => s.settings)
  const selected = kind ?? settings.mascot ?? 'muri'
  const source =
    selected === 'custom' && settings.mascotGif
      ? settings.mascotGif
      : ASSETS[selected === 'custom' ? 'muri' : selected] || muri
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const reducedMotion = useReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [frozenSource, setFrozenSource] = useState<string | null>(null)
  const freeze = selected === 'custom' && reducedMotion
  useEffect(() => {
    if (!freeze) return
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d')?.drawImage(image, 0, 0)
      setFrozenSource(source)
    }
    image.src = source
    return () => {
      cancelled = true
    }
  }, [freeze, source])
  const label =
    selected === 'custom'
      ? 'Your murmur companion'
      : `${selected[0].toUpperCase()}${selected.slice(1)}, your murmur companion`
  return (
    <span
      className={`mascot inline-flex shrink-0 items-center justify-center ${active ? 'mascot-working' : ''}`}
      style={{ width: size, height: size }}
    >
      {freeze && (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={label}
          className={frozenSource === source ? 'h-full w-full object-contain' : 'hidden'}
        />
      )}
      <img
        src={failedSource === source ? muri : source}
        alt={label}
        draggable={false}
        className={freeze && frozenSource === source ? 'hidden' : 'h-full w-full object-contain'}
        onError={() => setFailedSource(source)}
      />
    </span>
  )
}
