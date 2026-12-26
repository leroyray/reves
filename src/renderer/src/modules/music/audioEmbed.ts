import { isSamePath } from '@shared/utils'
import { toFileUrl } from '@/modules/editor/fileUrl'
import { fileTitle, playFromNote, usePlayer } from './playerStore'
import { formatDuration } from './time'
import './music.css'

const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>'

function update(el: HTMLElement): void {
  const { queue, index, playing, time, duration } = usePlayer.getState()
  const current = queue[index]
  const isCurrent = current !== undefined && isSamePath(current.audio, el.dataset.audio ?? '')
  const isPlaying = isCurrent && playing
  const length = isCurrent && duration ? duration : Number(el.dataset.duration) || 0
  const button = el.querySelector('button')!
  const range = el.querySelector('input')!
  if (el.dataset.state !== String(isPlaying)) {
    el.dataset.state = String(isPlaying)
    button.innerHTML = isPlaying ? PAUSE : PLAY
    button.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${fileTitle(el.dataset.audio ?? '')}`)
  }
  range.max = String(Math.max(1, Math.floor(length)))
  range.value = String(isCurrent ? time : 0)
  range.style.setProperty('--fill', `${length && isCurrent ? (time / length) * 100 : 0}%`)
  el.querySelector('time')!.textContent = isCurrent
    ? `${formatDuration(time)} / ${formatDuration(length)}`
    : length
      ? formatDuration(length)
      : ''
}

// One listener for every embed on screen, so closed notes leave nothing behind
usePlayer.subscribe(() => document.querySelectorAll<HTMLElement>('.mu-embed').forEach(update))

/** The player shown for ![[song.mp3]]. It plays through the app's player, so music outlives the note. */
export function createAudioEmbed(audioPath: string, notePath: string | null): HTMLElement {
  const el = document.createElement('div')
  el.className = 'mu-embed'
  el.dataset.audio = audioPath
  el.innerHTML =
    '<button type="button"></button><div><span></span><input type="range" class="mu-range" min="0" step="1"></div><time></time>'
  const title = el.querySelector('span')!
  title.textContent = fileTitle(audioPath)
  title.title = title.textContent
  const range = el.querySelector('input')!
  range.setAttribute('aria-label', `Position in ${title.textContent}`)

  const isCurrent = (): boolean => {
    const { queue, index } = usePlayer.getState()
    return isSamePath(queue[index]?.audio ?? '', audioPath)
  }
  el.querySelector('button')!.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (isCurrent()) usePlayer.getState().toggle()
    else void playFromNote(audioPath, notePath)
  })
  range.addEventListener('input', () => {
    const at = Number(range.value)
    if (isCurrent()) usePlayer.getState().seek(at)
    else void playFromNote(audioPath, notePath).then(() => usePlayer.getState().seek(at))
  })
  range.addEventListener('click', (e) => e.stopPropagation())

  // Reads only the length, then lets go of the file
  const probe = new Audio()
  probe.preload = 'metadata'
  probe.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(probe.duration)) el.dataset.duration = String(probe.duration)
    probe.removeAttribute('src')
    probe.load()
    update(el)
  })
  probe.src = toFileUrl(audioPath)
  update(el)
  return el
}
