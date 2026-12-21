export const SHELF_LINK_SCHEME = 'shelf-link'

const TOKEN = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const PREFIX = `${SHELF_LINK_SCHEME}://open/`
const LINK = new RegExp(`^${PREFIX}(${TOKEN})/?$`, 'i')
const LINK_IN_TEXT = new RegExp(`(${PREFIX}${TOKEN}/?)(?![\\w/%?#-])`, 'gi')

/** Only opaque local tokens can enter through the OS or document links. */
export function shelfLinkToken(url: string): string | null {
  return LINK.exec(url)?.[1].toLowerCase() ?? null
}

export function shelfLinkUrl(token: string): string {
  return `${PREFIX}${token}`
}

export const splitShelfLinks = (text: string): string[] => text.split(LINK_IN_TEXT)
