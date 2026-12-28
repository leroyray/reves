import { createReadStream } from 'fs'
import fs from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.oga': 'audio/ogg',
  '.m4v': 'video/mp4',
  '.css': 'text/css', // Style sheets that flashcards bring along
  '.pdf': 'application/pdf'
}

/**
 * Electron lets every page read a custom protocol, including websites embedded in a note.
 * Local files are only for the app's own window and the built-in PDF viewer inside it.
 */
export function isOwnRequest(details: Electron.OnBeforeRequestListenerDetails): boolean {
  let origin = details.frame?.origin
  if (!origin && details.referrer) origin = new URL(details.referrer).origin
  if (!origin) return false
  const devServer = process.env['ELECTRON_RENDERER_URL']
  return /^(file|reves-file|chrome-extension):\/\//.test(origin) || (!!devServer && origin === new URL(devServer).origin)
}

/** Streams a local file, honouring Range requests so audio and video can seek. */
export async function serveLocalFile(filePath: string, request: Request): Promise<Response> {
  let size: number
  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) return new Response('Not a file', { status: 404 })
    size = stat.size
  } catch {
    return new Response('File not found', { status: 404 })
  }

  const headers: Record<string, string> = {
    'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*', // Only the app's own pages get this far, see isOwnRequest
    'X-Content-Type-Options': 'nosniff'
  }

  let start = 0
  let end = size - 1
  let status = 200
  const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/)
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), size - 1)
    } else {
      start = Math.max(0, size - Number(range[2]))
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    status = 206
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  headers['Content-Length'] = String(size === 0 ? 0 : end - start + 1)
  if (size === 0) return new Response(null, { status, headers })

  const stream = createReadStream(filePath, { start, end })
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers })
}
