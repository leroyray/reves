import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export interface LightboxImage {
  src: string
  alt: string
}

/** Full-window image viewer. Scroll or click the image to zoom; Esc or click outside to close. */
export function ImageLightbox({
  image,
  onClose
}: {
  image: LightboxImage
  onClose: () => void
}): JSX.Element {
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <div
      role="dialog"
      aria-label={image.alt}
      onClick={onClose}
      onWheel={(e) =>
        setZoom((z) => Math.min(6, Math.max(1, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))
      }
      className="fixed inset-0 z-[90] overflow-auto bg-black/85 animate-fade-in"
    >
      <div className="min-w-full min-h-full w-max flex items-center justify-center p-6">
        <img
          src={image.src}
          alt={image.alt}
          onClick={(e) => {
            e.stopPropagation()
            setZoom((z) => (z > 1 ? 1 : 2))
          }}
          style={{
            width: `${92 * zoom}vw`,
            height: `${88 * zoom}vh`,
            maxWidth: 'none',
            cursor: zoom > 1 ? 'zoom-out' : 'zoom-in'
          }}
          className="object-contain"
        />
      </div>
      <button
        type="button"
        title="Close (Esc)"
        onClick={onClose}
        className="fixed top-11 right-4 w-8 h-8 rounded-md flex items-center justify-center bg-black/60 text-white hover:bg-black/80"
      >
        <X className="w-4 h-4" />
      </button>
    </div>,
    document.body
  )
}
