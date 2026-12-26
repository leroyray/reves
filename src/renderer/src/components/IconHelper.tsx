import {
  BookOpen,
  Table2,
  Compass,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Globe,
  Home,
  Music,
  Network,
  Radio,
  Settings
} from 'lucide-react'
import type { ModuleId } from '@shared/types'
import { useCyber } from '@/theme/cyber'
import { getFileCategory } from '@shared/utils'

/** 8 x 8 pixel pictures for the Cyberpunk theme, one byte per row */
const PIXELS: Record<ModuleId, number[]> = {
  home: [0x18, 0x3c, 0x7e, 0xff, 0x7e, 0x66, 0x66, 0x66],
  notes: [0x7e, 0x42, 0x5a, 0x42, 0x5a, 0x42, 0x5a, 0x7e],
  graph: [0xc0, 0xc3, 0x23, 0x1c, 0x1c, 0x24, 0xc3, 0xc3],
  media: [0x1f, 0x11, 0x11, 0x11, 0x13, 0x77, 0xf6, 0x60],
  radio: [0x42, 0x99, 0xa5, 0x18, 0x18, 0x3c, 0x24, 0x7e],
  atlas: [0x3c, 0x5a, 0x99, 0xff, 0x99, 0x99, 0x5a, 0x3c],
  documents: [0x00, 0xe7, 0x99, 0x99, 0x99, 0x99, 0xff, 0x18],
  settings: [0x18, 0x5a, 0x7e, 0xe7, 0xe7, 0x7e, 0x5a, 0x18]
}

export function ModuleIcon({
  id,
  className = 'w-4 h-4'
}: {
  id: ModuleId
  className?: string
}): JSX.Element {
  const cyber = useCyber()
  if (cyber && PIXELS[id]) {
    return (
      <svg viewBox="0 0 8 8" className={className} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
        <path d={PIXELS[id].flatMap((row, y) => [...Array(8).keys()].filter((x) => row & (0x80 >> x)).map((x) => `M${x} ${y}h1v1h-1z`)).join('')} />
      </svg>
    )
  }
  switch (id) {
    case 'home':
      return <Home className={className} />
    case 'notes':
      return <FileText className={className} />
    case 'graph':
      return <Network className={className} />
    case 'media':
      return <Music className={className} />
    case 'radio':
      return <Radio className={className} />
    case 'atlas':
      return <Globe className={className} />
    case 'documents':
      return <BookOpen className={className} />
    case 'settings':
      return <Settings className={className} />
    default:
      return <Compass className={className} />
  }
}

export function FileTypeIcon({
  extension,
  className = 'w-3.5 h-3.5'
}: {
  extension: string
  className?: string
}): JSX.Element {
  if (extension.toLowerCase() === '.base') {
    return <Table2 className={`${className} text-accent`} />
  }
  const cat = getFileCategory(extension)
  switch (cat) {
    case 'markdown':
      return <FileText className={`${className} text-accent`} />
    case 'pdf':
      return <BookOpen className={`${className} text-[#d66f80]`} />
    case 'image':
      return <FileImage className={`${className} text-[#5ea878]`} />
    case 'audio':
      return <FileAudio className={`${className} text-[#d49a47]`} />
    case 'video':
      return <FileVideo className={`${className} text-[#9b7cf5]`} />
    case 'text':
      return <FileCode2 className={`${className} text-fg-secondary`} />
    default:
      return <File className={`${className} text-fg-muted`} />
  }
}
