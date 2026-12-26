import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { useAppStore } from '@/store/useAppStore'
import { absolutePath } from './dashboardStore'
import { fillTemplate } from '@/utils/templateText'
import { dayKey } from './time'
import { FolderSelect, Modal } from './ui'

/** The day waiting for a folder to be chosen. */
const useAsk = create<{ date: Date | null }>(() => ({ date: null }))

export async function openDailyNote(date: Date): Promise<void> {
  const { activeWorkspace, config, createNoteAt, openFileTab, notify } = useAppStore.getState()
  if (!activeWorkspace) return
  const { dailyNoteFolder: folder, dailyNoteTemplate } = config.settings

  // The folder is always the user's choice, so ask when it is unset or missing here
  const folderPath = folder === null ? null : folder ? absolutePath(activeWorkspace.path, folder) : activeWorkspace.path
  if (folderPath === null || !(await window.reves.fs.exists(folderPath)).data) {
    useAsk.setState({ date })
    return
  }

  const name = dayKey(date)
  const filePath = absolutePath(folderPath, `${name}.md`)
  if ((await window.reves.fs.exists(filePath)).data) {
    openFileTab(filePath)
    return
  }

  let content = `# ${name}\n\n`
  if (dailyNoteTemplate) {
    const res = await window.reves.fs.readFileText(absolutePath(activeWorkspace.path, dailyNoteTemplate))
    if (res.ok && res.data !== undefined) content = fillTemplate(res.data, { title: name, date })
    else notify(`The daily note template "${dailyNoteTemplate}" could not be read, so it was not used.`, 'error')
  }
  await createNoteAt(folderPath, name, content)
}

export function DailyFolderDialog(): JSX.Element | null {
  const date = useAsk((s) => s.date)
  const current = useAppStore((s) => s.config.settings.dailyNoteFolder)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [folder, setFolder] = useState('')
  useEffect(() => setFolder(''), [date])
  if (!date) return null
  const close = (): void => useAsk.setState({ date: null })
  return (
    <Modal title="Where should daily notes go?" onClose={close}>
      <p className="hm-hint">
        {current
          ? `The daily note folder "${current}" is not in this workspace.`
          : 'Choose the folder once. You can change it later in Settings.'}
      </p>
      <FolderSelect value={folder} onChange={setFolder} label="Daily note folder" />
      <div className="hm-actions">
        <button type="button" className="hm-btn" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="hm-btn hm-btn-main"
          onClick={async () => {
            await updateSettings({ dailyNoteFolder: folder })
            close()
            await openDailyNote(date)
          }}
        >
          Use this folder
        </button>
      </div>
    </Modal>
  )
}
