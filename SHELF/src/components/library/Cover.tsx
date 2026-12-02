import { memo, useState } from 'react'
import { cn, displayName } from '@/lib/utils'
import { DocIcon, TYPE_COLOR } from '@/components/shared/DocIcon'
import type { DocumentRecord } from '@shared/types'

/** A document cover: real first-page thumbnail for PDFs, an elegant typographic fallback otherwise. */
export const Cover = memo(function Cover({ doc, className }: { doc: DocumentRecord; className?: string }) {
  const [failed, setFailed] = useState(false)
  const color = TYPE_COLOR[doc.type]
  const showThumb = doc.thumb && !failed

  return (
    <div
      data-shelf="cover"
      className={cn('relative overflow-hidden rounded-md border border-line bg-surface-2', className)}
      style={!showThumb ? { background: `linear-gradient(160deg, color-mix(in srgb, ${color} 9%, var(--shelf-card)) 0%, var(--shelf-card) 70%)` } : undefined}
    >
      {showThumb ? (
        <img
          src={`shelf://thumb/${doc.id}?v=${doc.thumb}`}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full bg-white object-cover object-top"
        />
      ) : (
        <div className="flex h-full flex-col p-3">
          <div className="h-[3px] w-6 rounded-full" style={{ background: color }} />
          <p className="mt-2.5 line-clamp-5 break-words font-serif text-[13px] font-medium leading-snug text-fg/85">
            {doc.title && doc.type !== 'docx' ? doc.title : displayName(doc)}
          </p>
          {doc.author && <p className="mt-1.5 line-clamp-2 text-[11px] text-muted">{doc.author}</p>}
          <div className="mt-auto flex items-end justify-between">
            <div className="space-y-1 opacity-50">
              <div className="h-[3px] w-12 rounded-full bg-fg/20" />
              <div className="h-[3px] w-9 rounded-full bg-fg/20" />
              <div className="h-[3px] w-14 rounded-full bg-fg/20" />
            </div>
            <DocIcon type={doc.type} size={22} className="opacity-70" />
          </div>
        </div>
      )}
    </div>
  )
})
