import { NlButton } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { readyVerdict, type ReadyItem, type ReadyLevel, type ReadyTarget } from '@/lib/ready-check'

/**
 * The ready check at the top of Production options (OL-116b, #328). The items
 * come from `readyCheck` (src/lib/ready-check.ts), computed from the stores on
 * every render, so a line goes away as soon as it is fixed. Each line has a
 * button to the section that fixes it. State is never shown by colour alone,
 * and red stays reserved for on air.
 */

const GROUPS: readonly { level: ReadyLevel; heading: string; mark: string }[] = [
  { level: 'cannot-start', heading: 'Cannot start', mark: '✕' },
  { level: 'check', heading: 'Things to check', mark: '!' },
  { level: 'note', heading: 'Note', mark: 'i' },
]

interface Props {
  items: readonly ReadyItem[]
  onGo: (target: ReadyTarget) => void
}

export function NlReadyCheck({ items, onGo }: Props) {
  const { verdict, text } = readyVerdict(items)
  return (
    <section
      aria-label="Ready check"
      data-verdict={verdict}
      className={cn(
        'flex flex-col gap-2 px-3 py-2 rounded-[var(--nl-radius-control)] border border-solid text-[13px]',
        verdict === 'ready' ? 'border-[var(--nl-line)]' : 'border-[var(--nl-warning)]',
      )}
    >
      <h2 className="m-0 text-[13px] font-semibold normal-case tracking-normal">
        <span aria-hidden="true" className="mr-1.5">{verdict === 'ready' ? '✓' : verdict === 'cannot-start' ? '✕' : '!'}</span>
        {text}
      </h2>
      {GROUPS.map(({ level, heading, mark }) => {
        const group = items.filter((i) => i.level === level)
        if (group.length === 0) return null
        return (
          <div key={level} className="flex flex-col gap-1">
            <h3 className="m-0 text-[11px] font-semibold uppercase tracking-wider text-[var(--nl-text-muted)]">{heading}</h3>
            <ul className="m-0 p-0 list-none flex flex-col gap-1">
              {group.map((item) => (
                <li key={item.key} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold shrink-0',
                      level === 'note' ? 'shadow-[inset_0_0_0_1.5px_var(--nl-text-muted)] text-[var(--nl-text-muted)]' : 'bg-[var(--nl-warning)] text-[var(--nl-warning-ink)]',
                    )}
                  >
                    {mark}
                  </span>
                  <span className="mr-auto">{item.message}</span>
                  <NlButton size="sm" onClick={() => onGo(item.target)}>{item.action}</NlButton>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
