import { useEffect, useMemo, useState } from 'react'
import type { VaultFile } from '@shared/types'
import { isMarkdownPath } from '@shared/utils'
import { parseDocument } from 'yaml'
import { splitFrontmatter } from '@/modules/editor/embedUtils'
import { rewriteNote } from '@/modules/editor/openNotes'
import { useAppStore } from '@/store/useAppStore'
import { COUNTRIES, type Country } from './geo'

/** Notes belong to a country through their "country" property, wherever they are in the workspace */

const names = new Map<string, string>()
for (const c of COUNTRIES) for (const n of [c.name, c.official, c.code, c.iso3, c.article]) names.set(n.toLowerCase(), c.code)

function codesOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).flatMap((v) => {
    // Links count too: [[France]] or [[Atlas/France|here]]
    const name = String(v ?? '').replace(/^\[\[|\]\]$/g, '').split('|')[0].split('/').pop()!.trim().toLowerCase()
    return names.get(name) ?? []
  })
}

/** What a city's notes say in their "city" property */
export const placeName = ({ name, country }: { name: string; country: string }): string => {
  const of = COUNTRIES.find((c) => c.code === country)?.name
  return of ? `${name}, ${of}` : name
}
const citiesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map((v) => String(v ?? '').replace(/^\[\[|\]\]$/g, '').split('|')[0].trim().toLowerCase()).filter(Boolean)

export function useCountryNotes(): { byCountry: Map<string, VaultFile[]>; byCity: Map<string, VaultFile[]>; noted: Set<string>; notes: VaultFile[] } {
  const revision = useAppStore((s) => s.indexRevision)
  const [notes, setNotes] = useState<VaultFile[]>([])
  useEffect(() => {
    let cancelled = false
    void window.reves.index.listFiles().then((res) => !cancelled && setNotes((res.data ?? []).filter((f) => isMarkdownPath(f.path))))
    return () => {
      cancelled = true
    }
  }, [revision])
  return useMemo(() => {
    const byCountry = new Map<string, VaultFile[]>()
    for (const note of notes) {
      const key = Object.keys(note.properties ?? {}).find((k) => k.toLowerCase() === 'country' || k.toLowerCase() === 'countries')
      if (key) for (const code of new Set(codesOf(note.properties[key]))) byCountry.set(code, [...(byCountry.get(code) ?? []), note])
    }
    for (const list of byCountry.values()) list.sort((a, b) => b.modifiedAt - a.modifiedAt)
    const byCity = new Map<string, VaultFile[]>()
    for (const note of notes) {
      const key = Object.keys(note.properties ?? {}).find((k) => /^cit(y|ies)$/i.test(k))
      if (key) for (const city of new Set(citiesOf(note.properties[key]))) byCity.set(city, [...(byCity.get(city) ?? []), note])
    }
    for (const list of byCity.values()) list.sort((a, b) => b.modifiedAt - a.modifiedAt)
    return { byCountry, byCity, noted: new Set(byCountry.keys()), notes }
  }, [notes])
}

/** Makes a note in the Atlas folder. Returns its path, or null after telling the user why not. */
export const createCountryNote = (country: Country, title: string): Promise<string | null> => createPlaceNote('country', country.name, title, country.name)

export async function createPlaceNote(property: 'country' | 'city', value: string, title: string, instead: string): Promise<string | null> {
  const { activeWorkspace, config, notify, refreshDirectory } = useAppStore.getState()
  if (!activeWorkspace) {
    notify('Open a workspace first, so that the note has a place.', 'error')
    return null
  }
  const separator = activeWorkspace.path.includes('\\') ? '\\' : '/'
  let dir = activeWorkspace.path
  for (const part of config.settings.atlasFolder.split(/[\\/]/).filter(Boolean)) {
    const next = `${dir}${separator}${part}`
    if (!(await window.reves.fs.exists(next)).data) {
      const made = await window.reves.fs.createFolder(dir, part)
      if (!made.ok) {
        notify(made.error ?? `The folder "${part}" could not be made.`, 'error')
        return null
      }
      await refreshDirectory(dir)
    }
    dir = next
  }
  const stem = title.replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, '-').slice(0, 100).replace(/[. ]+$/, '').trim() || instead
  const at = (n: number): string => `${dir}${separator}${stem}${n > 1 ? ` ${n}` : ''}.md`
  let n = 1
  while ((await window.reves.fs.exists(at(n))).data) n++
  const res = await window.reves.fs.writeFileText(at(n), `---\n${property}: ${JSON.stringify(value)}\n---\n\n`, false)
  if (!res.ok) {
    notify(res.error ?? 'The note could not be made.', 'error')
    return null
  }
  await refreshDirectory(dir)
  return at(n)
}

export const setCountry = (path: string, country: Country, belongs: boolean): Promise<boolean> => setPlace(path, 'country', country.name, belongs)

/** Adds or removes a country or city in a note's properties. The rest of the note stays as it is. */
export async function setPlace(path: string, property: 'country' | 'city', value: string, belongs: boolean): Promise<boolean> {
  const { notify } = useAppStore.getState()
  let broken = false
  const saved = await rewriteNote(path, (now) => {
    const { bodyStart } = splitFrontmatter(now)
    const head = now.slice(0, bodyStart).replace(/\r\n/g, '\n').replace(/^---[ \t]*\n/, '').replace(/\n?---[ \t]*\n*$/, '\n')
    const doc = parseDocument(head.trim() ? head : '')
    if (doc.errors.length > 0) {
      broken = true
      return null
    }
    const values = (doc.toJS() ?? {}) as Record<string, unknown>
    const spelled = property === 'country' ? /^countr(y|ies)$/i : /^cit(y|ies)$/i
    const key = Object.keys(values).find((k) => spelled.test(k)) ?? property
    const had = (Array.isArray(values[key]) ? values[key] : [values[key]]).filter((v) => v !== undefined && v !== null && v !== '')
    const same = property === 'country' ? codesOf : citiesOf
    const wanted = same(value)[0]
    const next = had.filter((v) => !same(v).includes(wanted))
    if (belongs) next.push(value)
    if (next.length > 0) doc.set(key, next.length === 1 ? next[0] : next)
    else doc.delete(key)
    const text = Object.keys((doc.toJS() ?? {}) as object).length > 0 ? `---\n${doc.toString({ lineWidth: 0 }).replace(/\n*$/, '\n')}---\n` : ''
    const all = text + (bodyStart === 0 && text ? '\n' : '') + now.slice(bodyStart)
    return now.includes('\r\n') ? all.replace(/\r?\n/g, '\r\n') : all
  })
  if (broken) {
    notify("This note's properties could not be read, so it was not changed.", 'error')
    return false
  }
  if (!saved.ok) notify(saved.error ?? 'The note could not be saved.', 'error')
  return saved.ok
}
