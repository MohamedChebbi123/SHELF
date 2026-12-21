import type { PassageAnchor } from '@shared/types'
import { t as tx } from '@shared/i18n'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { api, errorMessage } from './api'

async function copyLink(write: Promise<void>): Promise<void> {
  try {
    await write
    toast.success(tx('Shelf link copied'))
  } catch (error) {
    toast.error(errorMessage(error))
  }
}

export const copyHighlightLink = (id: number): Promise<void> => copyLink(api('links:copyHighlight', id))
export const copyPassageLink = (id: number, passage: PassageAnchor): Promise<void> => copyLink(api('links:copyPassage', id, passage))

export function reportMissingPassage(passage: PassageAnchor): void {
  toast.info(tx('Could not locate the exact passage: {quote}', { quote: passage.text.slice(0, 140) }))
}

export async function openShelfLinks(urls: string[]): Promise<void> {
  for (const url of urls) {
    try {
      const target = await api('links:resolve', url)
      const ui = useUi.getState()
      ui.closeSearch()
      ui.setPalette(false)
      ui.showHelp(null)
      useTabs.getState().open(target.documentId, { highlightId: target.highlightId, passage: target.passage })
      if (target.highlightMissing) toast.info(tx('The highlight was removed. Shelf opened its saved passage.'))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }
}
