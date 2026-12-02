import { useEffect } from 'react'
import { addFilePaths, addFolderPath } from '@/lib/actions'
import { t as tx } from '@shared/i18n'
import { useUi } from '@/stores/ui'

const SUPPORTED = /\.(pdf|epub|docx|txt|md|markdown)$/i

/** Dropping folders from Explorer adds them to the library; dropping documents opens them. */
export function useDropImport(): void {
  useEffect(() => {
    let depth = 0
    const isExternal = (e: DragEvent): boolean => Boolean(e.dataTransfer?.types.includes('Files'))

    const enter = (e: DragEvent): void => {
      if (!isExternal(e)) return
      depth++
      useUi.getState().setDragOver(true)
    }
    const leave = (e: DragEvent): void => {
      if (!isExternal(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) useUi.getState().setDragOver(false)
    }
    const over = (e: DragEvent): void => {
      if (!isExternal(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const drop = (e: DragEvent): void => {
      if (!isExternal(e)) return
      e.preventDefault()
      depth = 0
      useUi.getState().setDragOver(false)
      const items = [...(e.dataTransfer?.items ?? [])]
      const folders: string[] = []
      const files: string[] = []
      let unsupported = 0
      for (const item of items) {
        const file = item.getAsFile()
        if (!file) continue
        const path = window.shelf.pathForFile(file)
        if (!path) continue
        if (item.webkitGetAsEntry()?.isDirectory) folders.push(path)
        else if (SUPPORTED.test(path)) files.push(path)
        else unsupported++
      }
      void (async () => {
        for (const f of folders) await addFolderPath(f)
        if (files.length) await addFilePaths(files)
        if (unsupported) useUi.getState().toast('info', tx('Some dropped files were skipped — Shelf supports PDF, EPUB, DOCX, TXT and Markdown.'))
      })()
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
}
