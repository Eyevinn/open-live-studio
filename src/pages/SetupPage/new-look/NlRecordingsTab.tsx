import { NlButton, NlSelectField } from '@/components/new-look'
import { formatSize } from '@/lib/bucketBrowser'
import { cn } from '@/lib/cn'
import {
  DELETE_WARNING,
  NO_ACTIVATION_LABEL,
  RECORDINGS_EMPTY_MESSAGE,
  UPLOADING_MESSAGE,
  UPLOAD_RETRY_NOTE,
  canPlay,
  formatDuration,
  formatStartedAt,
  isInputRecording,
  playbackUnavailableMessage,
  uploadBannerHeadline,
  type RecordingRow,
} from '@/lib/recordings'
import { RecordingPlayerModal } from '../RecordingPlayerModal'
import { useRecordingsList } from '../RecordingsPanel'
import { NlDeleteDialog } from './NlDeleteDialog'
import { Notice, TABLE_FRAME } from './NlSidePanel'

/**
 * The Recordings tab of the new-look Inputs and outputs page (OL-117c,
 * studio#348): every field and action of Classic's Recordings tab, with the
 * same state and requests (`useRecordingsList`): the production, files and
 * input filters, play, download and delete (one at a time, after a question
 * that says what is deleted). Input recordings are grouped by activation.
 * Below 768 px there is no Delete (ADR-001); playing and downloading change
 * nothing, so they stay.
 */

export const RECORDINGS_DESCRIPTION = 'Files recorded by productions with a Recording output.'

interface NlRecordingsTabProps {
  isPhone: boolean
  /** Production to filter by when the tab is opened from a production row. */
  initialProductionId?: string | null
}

export function NlRecordingsTab({ isPhone, initialProductionId = null }: NlRecordingsTabProps) {
  const {
    productionFilter, isLoading, loadError, kindFilter, inputFilter,
    setProductionFilter, setKindFilter, setInputFilter, fetchList,
    rows, selectedProduction, banner, uploading, sortedProductions, inputOptions, sortedInputOptions,
    rowErrors, setRowError, downloadingId, confirmDelete, setConfirmDelete, deletingIds,
    playing, setPlaying, handleDownload, handleDelete, showEmpty, grouped, groups, showInputFilters,
  } = useRecordingsList(initialProductionId)

  const columns = grouped ? 8 : 7

  function renderRow(row: RecordingRow) {
    const r = row.recording
    const playable = canPlay(r)
    const deleting = deletingIds.has(r.id)
    const rowError = rowErrors.get(r.id)
    return (
      <tr key={r.id} data-testid={`recording-row-${r.id}`} className="border-t border-[var(--nl-line)] align-top">
        <td className="py-2 px-2 min-w-0">
          <span className="block nl-mono text-[11px] break-all">{row.fileName}</span>
          {!playable && <span className="block mt-0.5 text-[11px] text-[var(--nl-text-muted)]">{playbackUnavailableMessage(r)}</span>}
          {rowError && <span role="alert" className="block mt-0.5 text-[11px] text-[var(--nl-warning)]">{rowError}</span>}
        </td>
        {grouped && (
          <td className={cn('py-2 px-2 min-w-0', !isInputRecording(r) && 'text-[var(--nl-text-muted)]')}>
            <span className="block truncate" title={row.sourceLabel}>
              {row.sourceLabel}
              {r.partIndex !== undefined && <span className="ml-1 nl-mono text-[var(--nl-text-muted)]">#{r.partIndex + 1}</span>}
            </span>
          </td>
        )}
        <td className={cn('py-2 px-2 min-w-0', !row.productionExists && 'italic text-[var(--nl-text-muted)]')}>
          <span className="block truncate" title={row.productionName}>{row.productionName}</span>
        </td>
        <td className="py-2 px-2 text-[12px] text-[var(--nl-text-muted)]">{formatStartedAt(r.startedAt)}</td>
        <td className="py-2 px-2 nl-mono text-[11px]">{formatDuration(r.durationMs)}</td>
        <td className="py-2 px-2 nl-mono text-[11px]">{r.sizeBytes !== undefined ? formatSize(r.sizeBytes) : '—'}</td>
        <td className="py-2 px-2 min-w-0"><span className="block truncate text-[12px]" title={row.storage}>{row.storage}</span></td>
        <td className="py-1.5 px-2">
          <div className="flex flex-wrap justify-end gap-1.5">
            <NlButton
              size="sm"
              disabled={!playable || deleting}
              aria-label={`Play ${row.fileName}`}
              onClick={() => { setRowError(r.id, null); setPlaying(row) }}
            >
              Play
            </NlButton>
            <NlButton
              size="sm"
              disabled={!playable || deleting || downloadingId === r.id}
              aria-label={`Download ${row.fileName}`}
              onClick={() => void handleDownload(row)}
            >
              {downloadingId === r.id ? 'Preparing…' : 'Download'}
            </NlButton>
            {!isPhone && (
              <NlButton
                size="sm"
                variant="ghost"
                disabled={deleting || downloadingId === r.id}
                aria-busy={deleting || undefined}
                aria-label={`Delete ${row.fileName}`}
                onClick={() => { setRowError(r.id, null); setConfirmDelete(row) }}
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </NlButton>
            )}
          </div>
        </td>
      </tr>
    )
  }

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex flex-wrap items-end gap-3">
        <p className="m-0 mr-auto self-center text-[13px] text-[var(--nl-text-muted)]">{RECORDINGS_DESCRIPTION}</p>
        <span className="self-center nl-mono text-[11px] text-[var(--nl-text-muted)]">
          {rows.length} {rows.length === 1 ? 'recording' : 'recordings'}{isLoading ? ' · refreshing…' : ''}
        </span>
        <NlSelectField
          id="recordings-production-filter"
          label="Production"
          className="w-56"
          value={productionFilter ?? ''}
          onChange={(e) => void setProductionFilter(e.target.value || null)}
        >
          <option value="">All productions</option>
          {sortedProductions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          {productionFilter && !selectedProduction && <option value={productionFilter}>Deleted production ({productionFilter})</option>}
        </NlSelectField>
        {showInputFilters && (
          <NlSelectField
            id="recordings-kind-filter"
            label="Files"
            className="w-40"
            value={kindFilter ?? ''}
            onChange={(e) => void setKindFilter(e.target.value === 'program' || e.target.value === 'input' ? e.target.value : null)}
          >
            <option value="">Program and inputs</option>
            <option value="program">Program</option>
            <option value="input">Inputs</option>
          </NlSelectField>
        )}
        {showInputFilters && productionFilter !== null && kindFilter !== 'program' && (
          <NlSelectField
            id="recordings-input-filter"
            label="Input"
            className="w-48"
            value={inputFilter ?? ''}
            onChange={(e) => void setInputFilter(e.target.value || null)}
          >
            <option value="">All inputs</option>
            {sortedInputOptions.map(([mi, label]) => <option key={mi} value={mi}>{label}</option>)}
            {inputFilter && !inputOptions.has(inputFilter) && <option value={inputFilter}>{inputFilter}</option>}
          </NlSelectField>
        )}
        <NlButton onClick={() => void fetchList()} disabled={isLoading}>Refresh</NlButton>
      </div>

      {uploading && <Notice tone="neutral" role="status">{UPLOADING_MESSAGE}</Notice>}

      {banner && !uploading && (
        <Notice tone="warning" role="alert">
          <strong className="font-semibold">{uploadBannerHeadline(banner)}</strong>
          <p className="m-0">{banner.reason}</p>
          <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">{UPLOAD_RETRY_NOTE}</p>
        </Notice>
      )}

      {loadError && (
        <Notice tone="warning" role="alert">
          <div className="flex items-center gap-3">
            <span className="mr-auto">
              {loadError.message}
              {loadError.status === 503 && ' Recordings cannot be listed until the database is available again.'}
            </span>
            <NlButton size="sm" onClick={() => void fetchList()} disabled={isLoading}>Retry</NlButton>
          </div>
        </Notice>
      )}

      <div className={TABLE_FRAME}>
        <table className="w-full table-fixed border-collapse text-[13px]">
          <caption className="sr-only">Recordings</caption>
          <colgroup>
            <col />
            {grouped && <col className="w-[13%]" />}
            <col className="w-[14%]" />
            <col className="w-[13%]" />
            <col className="w-[7%]" />
            <col className="w-[7%]" />
            <col className="w-[11%]" />
            <col className={isPhone ? 'w-[160px]' : 'w-[230px]'} />
          </colgroup>
          <thead>
            <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
              <th scope="col" className="py-2 px-2 font-medium">File</th>
              {grouped && <th scope="col" className="py-2 px-2 font-medium">Source</th>}
              <th scope="col" className="py-2 px-2 font-medium">Production</th>
              <th scope="col" className="py-2 px-2 font-medium">Started</th>
              <th scope="col" className="py-2 px-2 font-medium">Duration</th>
              <th scope="col" className="py-2 px-2 font-medium">Size</th>
              <th scope="col" className="py-2 px-2 font-medium">Storage</th>
              <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {rows.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={columns} className="py-4 px-2 text-[var(--nl-text-muted)]">
                  {showEmpty ? RECORDINGS_EMPTY_MESSAGE : loadError ? 'Recordings could not be listed.' : 'Loading recordings…'}
                </td>
              </tr>
            </tbody>
          ) : grouped ? (
            groups.map((g) => (
              <tbody key={g.key} aria-label={`Activation ${g.activationId ?? 'unknown'}`}>
                <tr className="border-t border-[var(--nl-line)]">
                  <th colSpan={columns} scope="rowgroup" className="pt-3 pb-1 px-2 text-left text-[12px] font-semibold normal-case tracking-normal">
                    {g.activationId ? `${g.productionName} — activation of ${formatStartedAt(g.startedAt)}` : `${g.productionName} — ${NO_ACTIVATION_LABEL}`}
                    <span className="ml-2 font-normal text-[var(--nl-text-muted)]">{g.rows.length} {g.rows.length === 1 ? 'file' : 'files'}</span>
                  </th>
                </tr>
                {g.rows.map(renderRow)}
              </tbody>
            ))
          ) : (
            <tbody>{rows.map(renderRow)}</tbody>
          )}
        </table>
      </div>

      {confirmDelete && (
        <NlDeleteDialog
          name="this recording"
          message=""
          warning={DELETE_WARNING}
          details={
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[var(--nl-text)]">
              <dt className="text-[var(--nl-text-muted)]">File</dt>
              <dd className="m-0 nl-mono text-[12px] break-all">{confirmDelete.fileName}</dd>
              <dt className="text-[var(--nl-text-muted)]">Production</dt>
              <dd className="m-0 break-all">{confirmDelete.productionName}</dd>
              {isInputRecording(confirmDelete.recording) && (
                <>
                  <dt className="text-[var(--nl-text-muted)]">Source</dt>
                  <dd className="m-0 break-all">{confirmDelete.sourceLabel}</dd>
                </>
              )}
              <dt className="text-[var(--nl-text-muted)]">Started</dt>
              <dd className="m-0">{formatStartedAt(confirmDelete.recording.startedAt)}</dd>
              <dt className="text-[var(--nl-text-muted)]">Size</dt>
              <dd className="m-0 nl-mono">{confirmDelete.recording.sizeBytes !== undefined ? formatSize(confirmDelete.recording.sizeBytes) : 'unknown'}</dd>
            </dl>
          }
          onCancel={() => setConfirmDelete(null)}
          onDelete={() => void handleDelete(confirmDelete)}
        />
      )}

      {playing && (
        <RecordingPlayerModal
          recording={playing.recording}
          title={isInputRecording(playing.recording)
            ? `${playing.productionName} · ${playing.sourceLabel} — ${formatStartedAt(playing.recording.startedAt)}`
            : `${playing.productionName} — ${formatStartedAt(playing.recording.startedAt)}`}
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  )
}
