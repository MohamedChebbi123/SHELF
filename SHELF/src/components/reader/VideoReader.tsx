import { useState } from 'react'
import { Film } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/misc'
import { openExternal } from '@/lib/actions'
import { t as tx } from '@shared/i18n'
import type { DocumentRecord } from '@shared/types'

export function VideoReader({ doc }: { doc: DocumentRecord }) {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <EmptyState
        icon={<Film />}
        title={tx('Could not play this video')}
        action={<Button onClick={() => void openExternal(doc.id)}>{tx('Open in default app')}</Button>}
      >
        {tx('The file may be unavailable or use an unsupported video or audio codec.')}
      </EmptyState>
    )
  }

  return (
    <div className="flex h-full min-h-0 items-center justify-center bg-black">
      <video
        aria-label={doc.title || doc.name}
        className="max-h-full w-full"
        controls
        playsInline
        preload="metadata"
        src={`shelf://video/${doc.id}?revision=${doc.modifiedAt}`}
        onError={() => setFailed(true)}
      />
    </div>
  )
}
