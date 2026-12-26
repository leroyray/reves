import { useEffect, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import type { MusicBanner as Banner } from '@shared/dashboard'
import { normalizePath } from '@shared/utils'
import { ImageLightbox } from '@/components/ImageLightbox'
import { useCyber } from '@/theme/cyber'
import { FilteredImage } from '@/theme/FilteredImage'
import { Koi } from '@/theme/Koi'
import { imageUrl, useDashboardStore } from '@/modules/home/dashboardStore'
import { Check, Field, ImageField, Modal } from '@/modules/home/ui'
import { useLibrary } from './library'

/** Used until another picture is chosen, wherever it is in the workspace */
const FIRST_IMAGE = 'waiting-forever-looking-up.gif'

const change = (patch: Partial<Banner>): void =>
  useDashboardStore.getState().update((d) => ({ ...d, music: { ...d.music, ...patch } }))

/** The picture that fades into the Music page, and the button to change it */
export function MusicBanner(): JSX.Element | null {
  const root = useDashboardStore((s) => s.root)
  const banner = useDashboardStore((s) => s.data?.music)
  const ready = useLibrary((s) => s.status === 'ready')
  const [editing, setEditing] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  const [failed, setFailed] = useState(false)
  const cyber = useCyber()
  const url = imageUrl(root, banner?.image)
  useEffect(() => setFailed(false), [url])

  const isNew = banner !== undefined && banner.image === undefined
  useEffect(() => {
    if (!isNew || !ready || !root) return
    window.reves.index.resolveLink(FIRST_IMAGE, '').then((res) => {
      const store = useDashboardStore.getState()
      if (!res.data || store.root !== root || store.data?.music.image !== undefined) return
      change({ image: normalizePath(res.data).slice(normalizePath(root).length + 1) })
    })
  }, [isNew, ready, root])

  if (!banner) return null
  const koi = cyber && banner.koi
  const label = url || koi ? 'Edit banner' : 'Add banner'
  return (
    <>
      <button type="button" className="mu-icon mu-banner-edit" aria-label={label} title={label} onClick={() => setEditing(true)}>
        <ImageIcon />
      </button>
      {editing && (
        <Modal title="Music banner" onClose={() => setEditing(false)}>
          <div className="hm-field">
            <span>Image</span>
            <ImageField value={banner.image ?? null} emptyText="No banner" onChange={(image) => change({ image })} />
          </div>
          {cyber && <Check label="Show the swimming koi here instead of the picture" checked={banner.koi ?? false} onChange={(koi) => change({ koi })} />}
          <div className="hm-row">
            <Field label={`Height: ${banner.height}px`}>
              <input type="range" min={120} max={420} step={10} value={banner.height} onChange={(e) => change({ height: Number(e.target.value) })} />
            </Field>
            <Field label="Image position">
              <input type="range" min={0} max={100} value={banner.position} onChange={(e) => change({ position: Number(e.target.value) })} />
            </Field>
          </div>
        </Modal>
      )}
      {enlarged && url && <ImageLightbox image={{ src: url, alt: 'Banner' }} onClose={() => setEnlarged(false)} />}
      {/* Last, so that the page's columns directly follow the picture they overlap */}
      {koi && <span className="cy-pic reves-banner is-koi"><Koi /></span>}
      {!koi && url && !failed && (
        <FilteredImage
          src={url}
          alt=""
          title="Click to enlarge"
          className="reves-banner"
          position={banner.position}
          onClick={() => setEnlarged(true)}
          onError={() => setFailed(true)}
        />
      )}
    </>
  )
}
