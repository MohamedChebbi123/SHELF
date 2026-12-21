import { t as tx } from '@shared/i18n'
import { shelfLinkToken, splitShelfLinks } from '@shared/readerLinks'
import { openShelfLinks } from '@/lib/readerLinks'

/** Keep notes as plain text, with only Shelf's own stored destinations made clickable. */
export function ShelfNoteText({ text }: { text: string }) {
  return splitShelfLinks(text).map((part, i) => shelfLinkToken(part) ? (
    <a key={i} href={part} title={part} className="text-accent underline underline-offset-2" onClick={(event) => {
      event.preventDefault()
      void openShelfLinks([part])
    }}>{tx('Open in Shelf')}</a>
  ) : part)
}
