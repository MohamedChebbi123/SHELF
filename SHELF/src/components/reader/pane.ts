import { createContext, useContext } from 'react'
import type { SplitSide } from '@shared/types'

/** Which split pane a reader is rendered in (null outside split view). */
export const PaneContext = createContext<SplitSide | null>(null)
export const usePane = (): SplitSide | null => useContext(PaneContext)

/** Drag-and-drop data type for document tabs (never confused with files dropped from Explorer). */
export const TAB_MIME = 'application/x-shelf-tab'
