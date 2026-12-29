import { useCallback, useState } from 'react'
import { loadControllerSettings, saveControllerSettings, type ControllerSettings } from './controller-settings'

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** The new-look controller settings (OL-109a, #334), saved in this browser on every change. */
export function useControllerSettings(): [ControllerSettings, (next: ControllerSettings) => void] {
  const [settings, setSettings] = useState<ControllerSettings>(() => loadControllerSettings(browserStorage()))
  const update = useCallback((next: ControllerSettings) => {
    saveControllerSettings(browserStorage(), next)
    setSettings(next)
  }, [])
  return [settings, update]
}
