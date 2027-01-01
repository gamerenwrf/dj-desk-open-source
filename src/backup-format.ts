export const backupMaxBytes = 20 * 1024 * 1024
export const backupMaxLabel = '20 МБ'
export const backupPartBytes = 70_000
export const backupPartRows = 200
export const backupMaxParts = 600
export const restoreConfirm = 'ВОССТАНОВИТЬ'
export const backupTables = ['events', 'contacts', 'financial_transactions', 'tracks', 'setlists', 'checklist_templates', 'event_checklists', 'checklist_items', 'event_contacts', 'setlist_tracks'] as const
export type BackupTable = typeof backupTables[number]
export type BackupObject = { version: 1; data: Record<string, unknown> }
export type BackupPart = { seq: number; target: BackupTable; rows: unknown[] }
export const backupObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export async function readBackup(file: File): Promise<BackupObject> {
  if (!/\.json$/i.test(file.name)) throw new Error('Выбери файл с расширением .json.')
  if (!file.size || file.size > backupMaxBytes) throw new Error('Выбери JSON-файл резервной копии размером до ' + backupMaxLabel + '.')
  let parsed: unknown
  try { parsed = JSON.parse((new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(await file.arrayBuffer())).replace(/^\uFEFF/, '')) } catch { throw new Error('Это не читаемый JSON-файл.') }
  if (!backupObject(parsed) || parsed.version !== 1 || !backupObject(parsed.data)) throw new Error('Нужна резервная копия DJ Desk в формате версии 1.')
  return { ...parsed, version: 1, data: parsed.data }
}
export function splitBackup(backup: BackupObject): BackupPart[] {
  const parts: BackupPart[] = [], enc = new TextEncoder()
  for (const target of backupTables) {
    const source = backup.data[target]
    if (!Array.isArray(source)) throw new Error('В копии не хватает таблицы: ' + target)
    let rows: unknown[] = [], bytes = 2
    const flush = () => {
      if (!rows.length) return
      parts.push({ seq: parts.length, target, rows })
      if (parts.length > backupMaxParts) throw new Error('В копии слишком много записей для встроенного восстановления.')
      rows = []; bytes = 2
    }
    for (const row of source) {
      if (!backupObject(row)) throw new Error('В копии есть некорректная запись.')
      const size = enc.encode(JSON.stringify(row)).length + 1
      if (size + 2 > backupPartBytes) throw new Error('Одна из записей слишком большая.')
      if (rows.length >= backupPartRows || bytes + size > backupPartBytes) flush()
      rows.push(row); bytes += size
    }
    flush()
  }
  return parts
}
