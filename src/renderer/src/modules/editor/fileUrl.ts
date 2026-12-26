export function toFileUrl(filePath: string): string {
  return `reves-file://local?path=${encodeURIComponent(filePath)}`
}
