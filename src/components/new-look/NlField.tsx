import { useId } from 'react'
import { cn } from '@/lib/cn'
import { nlControlClasses } from './nlForm'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

/** New-look form fields (OL-107, #310). Each field has a visible label tied to its control. */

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
      <input id={fieldId} type={type} aria-describedby={hint !== undefined ? `${fieldId}-hint` : undefined} className={nlControlClasses} {...props} />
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
      <select id={fieldId} aria-describedby={hint !== undefined ? `${fieldId}-hint` : undefined} className={nlControlClasses} {...props}>
        {children}
      </select>
    </FieldFrame>
  )
}
