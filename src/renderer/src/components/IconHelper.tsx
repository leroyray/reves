import {
  BookOpen,
  Brain,
  Table2,
  Compass,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  GalleryVerticalEnd,
  Globe,
  Home,
  Music,
  Network,
  Radio,
  Settings
} from 'lucide-react'
import type { ModuleId } from '@shared/types'
import { getFileCategory } from '@shared/utils'

export function ModuleIcon({
  id,
  className = 'w-4 h-4'
}: {
  id: ModuleId
  className?: string
}): JSX.Element {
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
    case 'browser':
      return <Compass className={className} />
    case 'flashcards':
      return <GalleryVerticalEnd className={className} />
    case 'brain':
      return <Brain className={className} />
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
