/**
 * Save the I/O setup or a production to an Open Live config file (studio#265,
 * OL-79a). The backend builds the file (open-live#640, OL-78a):
 *
 *   GET /api/v1/config/export?sections=...    I/O file (`kind: io`)
 *   GET /api/v1/productions/:id/config/export production file (`kind: production`)
 *
 * The backend never writes a secret into the file; Studio writes the response
 * body to disk exactly as received and adds nothing to it.
 *
 * Where the file goes follows the keymap import/export glue (studio#175,
 * `ControllerPage/keymapFile.ts`): a transient `<a download>` with an object
 * URL. Browsers with the File System Access API (Chrome, Edge) get
 * `showSaveFilePicker` instead, so the user picks the folder.
 */

import { ApiError } from './api'

/** The backend's I/O sections (`ConfigSection` in open-live `docs/openapi.yaml`), in its order. */
export const IO_SECTIONS = ['sources', 'gateways', 'storage', 'intercom', 'graphics', 'outputs', 'recordings'] as const
export type IoSection = (typeof IO_SECTIONS)[number]

export const IO_SECTION_LABELS: Record<IoSection, string> = {
  sources: 'Sources',
  gateways: 'Gateways',
  storage: 'Storage',
  intercom: 'Intercom',
  graphics: 'Graphics',
  outputs: 'Outputs',
  recordings: 'Recordings',
}

/** File name suffix for every Open Live config file. */
export const CONFIG_FILE_EXTENSION = '.openlive.json'

/**
 * The fields every config file starts with (`ConfigFileEnvelope`). The rest of
 * the body is passed through untouched, so it is not typed here.
 */
export interface ConfigFile {
  format: 'open-live-config'
  schemaVersion: number
  kind: 'io' | 'production'
  exportedAt: string
  openLiveVersion: string
  sections: string[]
  [key: string]: unknown
}

/**
 * `?sections=` for the ticked sections, in the backend's order. `null` when
 * nothing is ticked: the backend answers an empty list with 400, so the dialog
 * does not send it.
 */
export function sectionsQuery(selected: Iterable<IoSection>): string | null {
  const want = new Set(selected)
  const names = IO_SECTIONS.filter((s) => want.has(s))
  return names.length > 0 ? `sections=${names.join(',')}` : null
}

/** `YYYY-MM-DD` in local time. */
export function fileDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Make `name` safe as a file name on every OS: characters Windows/macOS refuse
 * (and control characters) become `-`, runs of whitespace collapse, and
 * leading/trailing dots and spaces go. Empty → `fallback`.
 */
export function safeFileNamePart(name: string, fallback: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return cleaned.length > 0 ? cleaned : fallback
}

/**
 * The instance name from the backend URL. On OSC the host is
 * `<tenant>-<instance>.<service>.auto.<env>.osaas.io`, so the instance is the
 * part of the first label after the tenant. Elsewhere it is the first label
 * (`localhost`, `open-live.example.com` → `open-live`), or the whole host for
 * an IP address.
 */
export function instanceName(baseUrl: string): string {
  let host: string
  try {
    host = new URL(baseUrl).hostname
  } catch {
    return 'open-live'
  }
  if (host.length === 0) return 'open-live'
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) {
    return safeFileNamePart(host.replace(/[[\]]/g, ''), 'open-live')
  }
  const label = host.split('.')[0] ?? ''
  if (host.endsWith('.osaas.io')) {
    const dash = label.indexOf('-')
    if (dash > 0 && dash < label.length - 1) return safeFileNamePart(label.slice(dash + 1), 'open-live')
  }
  return safeFileNamePart(label, 'open-live')
}

/** `<instance>-io-<date>.openlive.json` */
export function ioFileName(instance: string, now: Date = new Date()): string {
  return `${safeFileNamePart(instance, 'open-live')}-io-${fileDate(now)}${CONFIG_FILE_EXTENSION}`
}

/** `<production name>-<date>.openlive.json` */
export function productionFileName(productionName: string, now: Date = new Date()): string {
  return `${safeFileNamePart(productionName, 'production')}-${fileDate(now)}${CONFIG_FILE_EXTENSION}`
}

/** The file body: the backend response, pretty-printed, nothing added. */
export function serializeConfigFile(file: ConfigFile): string {
  return `${JSON.stringify(file, null, 2)}\n`
}

// ---------------------------------------------------------------------------
// Where the file goes
// ---------------------------------------------------------------------------

/** The subset of the File System Access API used here (not in TS's lib.dom). */
interface WritableFileStream {
  write(data: Blob | string): Promise<void>
  close(): Promise<void>
}
interface SaveFileHandle {
  createWritable(): Promise<WritableFileStream>
}
interface SaveFilePickerOptions {
  suggestedName?: string
  types?: Array<{ description?: string; accept: Record<string, string[]> }>
}
export type ShowSaveFilePicker = (options?: SaveFilePickerOptions) => Promise<SaveFileHandle>

/** What the save needs from `window`; injectable for tests. */
export interface SaveEnv {
  showSaveFilePicker?: ShowSaveFilePicker
  document: Document
  URL: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>
}

function defaultEnv(): SaveEnv {
  const w = window as Window & { showSaveFilePicker?: ShowSaveFilePicker }
  return {
    showSaveFilePicker: typeof w.showSaveFilePicker === 'function' ? w.showSaveFilePicker.bind(w) : undefined,
    document,
    URL,
  }
}

/** `picker`: Chrome/Edge ask where to save; `download`: Safari/Firefox download the file. */
export type SaveMode = 'picker' | 'download'

export function saveMode(env: Pick<SaveEnv, 'showSaveFilePicker'> = defaultEnv()): SaveMode {
  return typeof env.showSaveFilePicker === 'function' ? 'picker' : 'download'
}

/** The dialog's line about where the file goes. */
export function saveModeNote(mode: SaveMode): string {
  return mode === 'picker'
    ? 'Your browser will ask where to save the file.'
    : "Your browser will download the file to its downloads folder (this browser can't ask for a folder)."
}

/** What happened: `cancelled` when the user closed the save dialog. */
export type SaveOutcome = 'saved' | 'downloaded' | 'cancelled'

function isDomError(err: unknown, ...names: string[]): boolean {
  return typeof err === 'object' && err !== null && names.includes((err as { name?: unknown }).name as string)
}

/** The `<a download>` path, as the keymap export does it (studio#175). */
export function downloadFile(body: string, fileName: string, env: SaveEnv = defaultEnv()): void {
  const blob = new Blob([body], { type: 'application/json' })
  const url = env.URL.createObjectURL(blob)
  try {
    const anchor = env.document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    anchor.rel = 'noopener'
    env.document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    env.URL.revokeObjectURL(url)
  }
}

/**
 * Write `body` to `fileName`: through `showSaveFilePicker` when the browser
 * has it, else as a download. If the picker cannot be shown (it needs a recent
 * user gesture, and the export request may have taken that long) the file is
 * downloaded instead, so the save is not lost.
 */
export async function saveFile(body: string, fileName: string, env: SaveEnv = defaultEnv()): Promise<SaveOutcome> {
  if (env.showSaveFilePicker) {
    let handle: SaveFileHandle | null = null
    try {
      handle = await env.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: 'Open Live config file', accept: { 'application/json': ['.json'] } }],
      })
    } catch (err) {
      if (isDomError(err, 'AbortError')) return 'cancelled'
      if (!isDomError(err, 'SecurityError', 'NotAllowedError')) throw err
    }
    if (handle) {
      const writable = await handle.createWritable()
      await writable.write(body)
      await writable.close()
      return 'saved'
    }
  }
  downloadFile(body, fileName, env)
  return 'downloaded'
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** The backend's error for a failed export, said plainly. */
export function exportErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return `The server refused the section list: ${err.message}`
      case 404:
        return 'Production not found. It may have been deleted; refresh the list and try again.'
      case 503:
        return 'The server could not read the configuration from its database (503). Try again in a moment.'
      default:
        return `Could not export the configuration (${err.status}): ${err.message}`
    }
  }
  if (err instanceof Error && err.message) return `Could not save the file: ${err.message}`
  return 'Could not save the file.'
}
