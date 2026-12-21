import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { BarChart3, BookCheck, Clock, FileText, Flame, Layers3 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { api, errorMessage } from '@/lib/api'
import { openDoc } from '@/lib/actions'
import { cn, dateLocale, displayName, formatDate, plural } from '@/lib/utils'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import type { ReadingStats } from '@shared/types'
import { getLocale, t as tx } from '@shared/i18n'

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 1) return ms > 0 ? tx('< 1 min') : tx('0 min')
  if (min < 60) return tx('{m} min', { m: min })
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? tx('{h} h {m} min', { h, m }) : tx('{h} h', { h })
}

function Tile({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint?: string }) {
  return (
    <div data-shelf="panel" className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex items-center gap-2 text-xs text-muted [&_svg]:size-3.5">
        {icon}
        {label}
      </div>
      <p className="mt-1.5 font-display text-[24px] font-semibold tabular-nums tracking-tight text-fg">{value}</p>
      {hint && <p className="mt-0.5 text-2xs text-subtle">{hint}</p>}
    </div>
  )
}

/** Active reading minutes per day for the last 30 days (single series → no legend; the title names it). */
function DailyChart({ daily }: { daily: ReadingStats['daily'] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(...daily.map((d) => d.minutes), 1)
  const nice = max <= 30 ? Math.ceil(max / 10) * 10 || 10 : max <= 120 ? Math.ceil(max / 30) * 30 : Math.ceil(max / 60) * 60
  const H = 140
  const total = daily.reduce((n, d) => n + d.minutes, 0)
  return (
    <figure data-tour="stats-chart" data-shelf="panel" className="rounded-xl border border-line bg-surface p-4">
      <figcaption className="mb-3 flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-fg">{tx('Reading time per day')}</span>
        <span className="text-xs text-subtle">{tx('Last 30 days · {total}', { total: formatDuration(total * 60_000) })}</span>
      </figcaption>
      <div className="relative flex gap-3">
        <div className="flex w-9 shrink-0 flex-col justify-between text-right text-2xs tabular-nums text-subtle" style={{ height: H }} aria-hidden>
          <span>{nice}m</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: H }} onMouseLeave={() => setHover(null)}>
          {/* Recessive gridlines: top value and baseline only. */}
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-line" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 border-t border-line-strong" aria-hidden />
          <div className="absolute inset-0 flex items-end gap-[2px]" role="img" aria-label={`Reading minutes per day over the last 30 days, ${total} minutes in total`}>
            {daily.map((d, i) => {
              const h = d.minutes ? Math.max(3, (d.minutes / nice) * H) : 0
              return (
                <div key={d.day} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
                  {/* The hit target is the full column, larger than the mark. */}
                  <div
                    className={cn('w-full rounded-t-[4px] transition-opacity', hover !== null && hover !== i && 'opacity-50')}
                    style={{ height: h, background: 'var(--chart-bar)' }}
                  />
                </div>
              )
            })}
          </div>
          {hover !== null && (
            <div
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-line-strong bg-elevated px-2 py-1 text-xs shadow-pop"
              style={{ left: `${((hover + 0.5) / daily.length) * 100}%` }}
            >
              <span className="text-muted">{format(parseISO(daily[hover].day), 'EEE d MMM', { locale: dateLocale() })}</span>
              <span className="ml-2 font-medium tabular-nums text-fg">{daily[hover].minutes} min</span>
            </div>
          )}
        </div>
      </div>
      <div className="ml-12 mt-1.5 flex justify-between text-2xs text-subtle" aria-hidden>
        <span>{format(parseISO(daily[0].day), 'd MMM', { locale: dateLocale() })}</span>
        <span>{format(parseISO(daily[14].day), 'd MMM', { locale: dateLocale() })}</span>
        <span>{tx('Today')}</span>
      </div>
      <table className="sr-only">
        <caption>{tx('Reading minutes per day')}</caption>
        <thead>
          <tr>
            <th>{tx('Day')}</th>
            <th>{tx('Minutes')}</th>
          </tr>
        </thead>
        <tbody>
          {daily.map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{d.minutes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

export function StatsView() {
  const [stats, setStats] = useState<ReadingStats | null>(null)
  const load = useCallback(() => {
    void api('stats:get')
      .then(setStats)
      .catch((e) => toast.error(errorMessage(e)))
  }, [])
  useEffect(load, [load])

  if (!stats)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-5" />
      </div>
    )

  const empty = stats.sessions === 0
  return (
    <div className="h-full overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[920px] px-6 pb-14 pt-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 data-shelf="page-title" className="font-display text-[22px] font-semibold tracking-tight text-fg">{tx('Reading statistics')}</h1>
            <p className="mt-0.5 max-w-xl text-[12.5px] text-muted">
              {tx(
                'Only active reading counts: time stops after 90 seconds without interaction or when Shelf is in the background, and sessions under 10 seconds are ignored. Everything stays on this computer.'
              )}
            </p>
          </div>
          {!empty && (
            <Button
              variant="ghost"
              size="sm"
              data-tour="stats-reset"
              onClick={() =>
                useUi.getState().askConfirm({
                  title: tx('Reset reading statistics?'),
                  message: tx('All recorded reading sessions and completion marks are deleted. Reading positions, bookmarks and highlights are kept.'),
                  confirmLabel: tx('Reset statistics'),
                  danger: true,
                  onConfirm: async () => {
                    await api('stats:clear')
                    load()
                  }
                })
              }
            >
              {tx('Reset')}
            </Button>
          )}
        </div>

        {empty ? (
          <div className="h-[60vh]">
            <EmptyState icon={<BarChart3 />} title={tx('No reading recorded yet')}>
              {tx('Open a document and read for a little while. Shelf records active reading time, pages and finished books — never just because a file was opened.')}
            </EmptyState>
          </div>
        ) : (
          <>
            <div data-tour="stats-totals" className="mt-5 grid grid-cols-2 gap-2.5 md:grid-cols-3">
              <Tile icon={<Clock />} label={tx('Total reading time')} value={formatDuration(stats.totalActiveMs)} hint={plural(stats.sessions, 'session')} />
              <Tile icon={<FileText />} label={tx('Pages read')} value={stats.pagesRead.toLocaleString(getLocale())} hint={tx('PDF pages read for at least 10 seconds')} />
              <Tile icon={<BookCheck />} label={tx('Finished')} value={stats.completed.toLocaleString(getLocale())} hint={tx('Read to the end')} />
              <Tile icon={<Layers3 />} label={tx('Documents read')} value={stats.documentsRead.toLocaleString(getLocale())} hint={tx('{count} opened', { count: stats.documentsOpened.toLocaleString(getLocale()) })} />
              <Tile
                icon={<Clock />}
                label={tx('Average session')}
                value={formatDuration(stats.sessions ? stats.totalActiveMs / stats.sessions : 0)}
              />
              <Tile icon={<Flame />} label={tx('Reading streak')} value={plural(stats.streakDays, 'day')} hint={tx('Consecutive days with 1+ minute')} />
            </div>

            <div className="mt-2.5">
              <DailyChart daily={stats.daily} />
            </div>

            <div className="mt-2.5 grid gap-2.5 md:grid-cols-2">
              <section data-tour="stats-most" data-shelf="panel" className="rounded-xl border border-line bg-surface p-4">
                <h2 className="mb-2 text-[13px] font-medium text-fg">{tx('Most read')}</h2>
                {stats.topDocuments.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => openDoc({ id: d.id, name: d.name, missing: false })}
                    className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-hover"
                  >
                    <DocIcon type={d.type} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{displayName(d)}</span>
                    {d.percent !== null && <span className="text-2xs tabular-nums text-subtle">{Math.round(d.percent * 100)}%</span>}
                    <span className="w-20 text-right text-xs tabular-nums text-muted">{formatDuration(d.activeMs)}</span>
                  </button>
                ))}
              </section>
              <section data-tour="stats-recent" data-shelf="panel" className="rounded-xl border border-line bg-surface p-4">
                <h2 className="mb-2 text-[13px] font-medium text-fg">{tx('Recent sessions')}</h2>
                {stats.recent.map((r, i) => (
                  <div key={i} className="flex items-center gap-2.5 px-1.5 py-1.5">
                    <DocIcon type={r.type} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{displayName({ name: r.name })}</span>
                    <span className="text-2xs text-subtle">{formatDate(r.startedAt)}</span>
                    <span className="w-24 text-right text-xs tabular-nums text-muted">
                      {formatDuration(r.activeMs)}
                      {r.pagesRead ? ` · ${r.pagesRead}p` : ''}
                    </span>
                  </div>
                ))}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
