// PowerPoint slides laid out by the main process (electron/main/formats/pptxSlides.ts), made safe to show: the HTML
// is parsed in an inert document (nothing loads), sanitized in place with its styles kept (see docxRender.ts), and
// handed to the reader as nodes.
import type { SlideDeck } from '@shared/types'
import { sanitizeStyledNodes } from './docxRender'

/** The class of the element the slides are shown in. */
export const SLIDES_SCOPE = 'shelf-pptx'

export interface RenderedSlides {
  /** Sanitized slide nodes; the reader mounts a copy. */
  body: DocumentFragment
}

export function renderSlides(deck: SlideDeck): RenderedSlides {
  const inert = document.implementation.createHTMLDocument('')
  const root = inert.createElement('div')
  // An inert document runs no scripts and loads nothing, even before sanitizing.
  root.innerHTML = deck.html
  sanitizeStyledNodes(root)
  const body = inert.createDocumentFragment()
  body.append(...root.childNodes)
  return { body }
}
