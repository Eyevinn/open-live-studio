/**
 * The look switch (OL-107, #310): Studio has two looks, Classic (today's) and
 * the new look. The choice belongs to the browser, never to the production —
 * it lives in `localStorage` only and is never sent anywhere, so two people on
 * the same production can use different looks.
 *
 * Classic is the default. Since OL-118 (#321) the "Try the new look" /
 * "Back to Classic" button switches; `?look=new` and `?look=classic` still
 * work too, and the URL choice is saved so it survives a reload.
 *
 * The active look is exposed on `<html data-look="…">`. Only `new` sets the
 * attribute; Classic leaves the document exactly as it was, so every
 * new-look token in `index.css` is scoped under `[data-look='new']` and
 * Classic stays pixel-identical.
 */

export type Look = 'classic' | 'new'

export const DEFAULT_LOOK: Look = 'classic'
export const LOOK_STORAGE_KEY = 'openlive.look'
export const LOOK_QUERY_PARAM = 'look'
export const LOOK_ATTRIBUTE = 'data-look'

/**
 * Whether the "Try the new look" / "Back to Classic" button is shown. On since
 * the new look is complete (OL-118b, #372). Classic is still the default.
 */
export const LOOK_TOGGLE_VISIBLE = true

/** Where the "what was missing?" answer is filed (OL-118a, #371). */
export const LOOK_FEEDBACK_NEW_ISSUE_URL = 'https://github.com/Eyevinn/open-live-studio/issues/new'

/** The one optional question asked after "Back to Classic" (OL-118a, #371). */
export const MISSING_QUESTION = 'What was missing in the new look?'

const ISSUE_TITLE_PREFIX = 'New look: '
const ISSUE_TITLE_MAX = 60

/**
 * A pre-filled "new issue" page on GitHub for a "what was missing?" answer, or
 * `null` when there is nothing to send. Only builds a link: the user reads it
 * on GitHub and sends it themselves — Studio never posts it.
 */
export function missingFeatureIssueUrl(answer: string): string | null {
  const text = answer.trim()
  if (text === '') return null
  const firstLine = (text.split('\n')[0] ?? '').trim()
  const summary = firstLine.length > ISSUE_TITLE_MAX ? `${firstLine.slice(0, ISSUE_TITLE_MAX - 1).trimEnd()}…` : firstLine
  const title = `${ISSUE_TITLE_PREFIX}${summary}`
  const body = [
    `**${MISSING_QUESTION}**`,
    '',
    text,
    '',
    '---',
    '_Written in the question after "Back to Classic" in Open Live Studio._',
  ].join('\n')
  return `${LOOK_FEEDBACK_NEW_ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
}

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'setItem'>

export function parseLook(value: unknown): Look | null {
  return value === 'classic' || value === 'new' ? value : null
}

/** The look requested in a query string (`?look=new` / `?look=classic`), if any. */
export function lookFromSearch(search: string): Look | null {
  return parseLook(new URLSearchParams(search).get(LOOK_QUERY_PARAM))
}

export function readStoredLook(storage: ReadableStorage | undefined): Look | null {
  try {
    return parseLook(storage?.getItem(LOOK_STORAGE_KEY))
  } catch {
    // Storage can throw (privacy mode, blocked cookies) — fall back to the default.
    return null
  }
}

export function writeStoredLook(storage: WritableStorage | undefined, look: Look): void {
  try {
    storage?.setItem(LOOK_STORAGE_KEY, look)
  } catch {
    // intentionally empty — the look still applies for this page, it just isn't remembered
  }
}

/** URL beats the saved choice, which beats the default (Classic). */
export function resolveLook(search: string, storage: ReadableStorage | undefined): Look {
  return lookFromSearch(search) ?? readStoredLook(storage) ?? DEFAULT_LOOK
}

/** Reflect the look on the document root. Classic removes the attribute entirely. */
export function applyLook(root: Pick<Element, 'setAttribute' | 'removeAttribute'>, look: Look): void {
  if (look === 'new') root.setAttribute(LOOK_ATTRIBUTE, 'new')
  else root.removeAttribute(LOOK_ATTRIBUTE)
}

interface LookEnvironment {
  search: string
  storage: (ReadableStorage & WritableStorage) | undefined
  root: Pick<Element, 'setAttribute' | 'removeAttribute'>
}

/**
 * Resolve the look at start-up, save a URL choice so it survives a reload,
 * and apply it to the document before the first render (no flash of the
 * other look).
 */
export function initLook(env: LookEnvironment): Look {
  const look = resolveLook(env.search, env.storage)
  if (lookFromSearch(env.search) !== null) writeStoredLook(env.storage, look)
  applyLook(env.root, look)
  return look
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export function browserLookEnvironment(): LookEnvironment {
  return {
    search: globalThis.location?.search ?? '',
    storage: browserStorage(),
    root: document.documentElement,
  }
}
