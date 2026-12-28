import { useEffect, useState } from 'react'
import { NlButton, NlStatus } from '@/components/new-look'

/** Hide button for a new-look panel header. */
export function HideButton({ panelName, onHide }: { panelName: string; onHide: () => void }) {
  return (
    <NlButton size="sm" variant="ghost" onClick={onHide} aria-label={`Hide the ${panelName} panel`}>Hide</NlButton>
  )
}

/**
 * On air (red) / Preview (green) mark for a source shown in a panel (OL-107
 * colours). Always with text, never colour alone. Renders nothing otherwise.
 */
export function TallyTag({ onAir, preview }: { onAir: boolean; preview: boolean }) {
  if (onAir) return <NlStatus state="onAir" />
  if (preview) return <NlStatus state="next" label="Preview" />
  return null
}

/** Copies `value` and confirms in the label ("Copied"), for 1.5 s. */
export function CopyButton({ label, value, ariaLabel }: { label: string; value: string; ariaLabel?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <NlButton
      size="sm"
      title={value}
      aria-label={ariaLabel ?? label}
      onClick={() => { void navigator.clipboard.writeText(value).then(() => setCopied(true)) }}
    >
      {copied ? 'Copied' : label}
    </NlButton>
  )
}
