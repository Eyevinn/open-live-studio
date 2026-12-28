import { useId } from 'react'
import { cn } from '@/lib/cn'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

/** New-look form fields (OL-107, #310). Each field has a visible label tied to its control. */
const controlClasses = cn(
  'w-full h-8 px-2 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-field)] text-[var(--nl-text)] text-xs',
  'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
  'placeholder:text-[var(--nl-text-muted)]',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
  'disabled:opacity-50 disabled:cursor-not-allowed',
)

interface FieldFrameProps {
  id: string
  label: ReactNode
  hint?: ReactNode
  className?: string
  children: ReactNode
}

function FieldFrame({ id, label, hint, className, children }: FieldFrameProps) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <label htmlFor={id} className="text-xs font-medium text-[var(--nl-text-muted)]">{label}</label>
      {children}
      {hint !== undefined && <p id={`${id}-hint`} className="m-0 text-[11px] text-[var(--nl-text-muted)]">{hint}</p>}
    </div>
  )
}

interface NlTextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  label: ReactNode
  hint?: ReactNode
  className?: string
}

export function NlTextField({ label, hint, className, id, type = 'text', ...props }: NlTextFieldProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} className={className}>
      <input id={fieldId} type={type} aria-describedby={hint !== undefined ? `${fieldId}-hint` : undefined} className={controlClasses} {...props} />
    </FieldFrame>
  )
}

interface NlSelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> {
  label: ReactNode
  hint?: ReactNode
  className?: string
}

export function NlSelectField({ label, hint, className, id, children, ...props }: NlSelectFieldProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} className={className}>
      <select id={fieldId} aria-describedby={hint !== undefined ? `${fieldId}-hint` : undefined} className={controlClasses} {...props}>
        {children}
      </select>
    </FieldFrame>
  )
}
