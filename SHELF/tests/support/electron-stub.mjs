// Minimal stand-in for the "electron" module in unit tests. Only what imported modules touch at load time.
import { tmpdir } from 'node:os'

export const app = {
  getPath: () => tmpdir(),
  isPackaged: false,
  getVersion: () => '0.0.0-test',
  getAppPath: () => process.cwd()
}
export const dialog = { showMessageBox: async () => ({ response: 1, checkboxChecked: false }) }
export const shell = { openExternal: async () => undefined }
export class BrowserWindow {
  static fromWebContents() {
    return null
  }
  static getAllWindows() {
    return []
  }
}
export default { app, dialog, shell, BrowserWindow }
