import { useEffect, useState } from 'react'
import type { AtlasKeys } from '@shared/atlas'
import { useAppStore } from '@/store/useAppStore'
import { Header, SettingRow } from '../SettingsView'
import { refreshKeys, useAtlas } from './atlasStore'
import type { Borders } from './geo'

const FIELD = 'w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none'
const BUTTON = 'hm-btn'
const BORDERS: Array<{ id: Borders; label: string; about: string }> = [
  { id: 'marked', label: 'Marked as disputed', about: 'Disputed borders are dashed. Point at a disputed area to see who controls it and who claims it.' },
  { id: 'control', label: 'Current control', about: 'Each area belongs to whoever controls it now, with no disputed borders marked.' },
  { id: 'india', label: "India's official map", about: 'All of Jammu and Kashmir and Ladakh are part of India, as on maps published there. Disputed borders elsewhere are dashed.' }
]

export function AtlasSettings({ folders }: { folders: string[] }): JSX.Element {
  const folder = useAppStore((s) => s.config.settings.atlasFolder)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const keys = useAtlas((s) => s.keys)
  const borders = useAtlas((s) => s.borders)
  useEffect(() => {
    void refreshKeys().catch(() => {})
  }, [])
  return (
    <>
      <Header title="Atlas" description="The globe, its live feeds and your notes about countries." />
      <SettingRow label="Notes Folder" description="Where new notes about a country are saved. It is made when you first need it.">
        <select aria-label="Atlas notes folder" value={folder} onChange={(e) => updateSettings({ atlasFolder: e.target.value })} className={FIELD}>
          <option value="">Main folder</option>
          {folder && !folders.includes(folder) && <option value={folder}>{folder} (new)</option>}
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </SettingRow>
      <SettingRow label="Disputed Borders" description={BORDERS.find((b) => b.id === borders)!.about}>
        <select aria-label="Disputed borders" value={borders} onChange={(e) => useAtlas.setState({ borders: e.target.value as Borders, area: null })} className={FIELD}>
          {BORDERS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
      </SettingRow>
      <Keys
        label="Satellite map"
        description="Optional. The 2D map's satellite view is sharper with a free Esri (ArcGIS Location Platform) API key. It is stored encrypted on this computer."
        isSet={keys.esri}
        fields={[['esri', 'Key']]}
      />
      <Keys
        label="Ships"
        description="Ships need a free key from aisstream.io. It is stored encrypted on this computer."
        isSet={keys.ships}
        fields={[['ships', 'Key']]}
      />
      <Keys
        label="Flights"
        description="Optional. With a free account on opensky-network.org, planes update more often. Make an API client there and paste both parts."
        isSet={keys.flights}
        fields={[['flightsId', 'Client ID'], ['flightsSecret', 'Client secret']]}
      />
    </>
  )
}

function Keys({ label, description, isSet, fields }: { label: string; description: string; isSet: boolean; fields: Array<[keyof AtlasKeys, string]> }): JSX.Element {
  const notify = useAppStore((s) => s.notify)
  const [values, setValues] = useState<AtlasKeys>({})
  const isFull = fields.every(([k]) => values[k]?.trim())
  const save = async (next: AtlasKeys, done: string): Promise<void> => {
    const res = await window.reves.atlas.saveKeys(next)
    if (!res.ok) return notify(res.error ?? 'The key could not be saved.', 'error')
    setValues({})
    await refreshKeys()
    notify(done, 'success')
  }
  return (
    <SettingRow label={label} description={description}>
      {isSet ? (
        <div className="flex items-center gap-3 text-xs">
          <span className="text-fg-secondary">Key saved</span>
          <button type="button" className={BUTTON} onClick={() => void save(Object.fromEntries(fields.map(([k]) => [k, ''])), 'Key removed')}>Remove</button>
        </div>
      ) : (
        <form
          className="flex flex-col items-end gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (isFull) void save(Object.fromEntries(fields.map(([k]) => [k, values[k]!.trim()])), 'Key saved')
          }}
        >
          {fields.map(([k, name]) => (
            <input key={k} type="password" autoComplete="off" aria-label={`${label}: ${name}`} placeholder={name} value={values[k] ?? ''} onChange={(e) => setValues({ ...values, [k]: e.target.value })} className={FIELD} />
          ))}
          <button type="submit" disabled={!isFull} className={BUTTON}>Save key</button>
        </form>
      )}
    </SettingRow>
  )
}
