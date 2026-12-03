import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS, INVOKE_CHANNELS, PATH_GRANT_CHANNEL, SEND_CHANNELS, type ShelfBridge } from '../../shared/ipc'

const invokeSet = new Set<string>(INVOKE_CHANNELS)
const sendSet = new Set<string>(SEND_CHANNELS)
const eventSet = new Set<string>(EVENT_CHANNELS)

// A deliberately narrow bridge: only whitelisted channels can be reached from the renderer.
const bridge: ShelfBridge = {
  invoke(channel, ...args) {
    if (!invokeSet.has(channel)) return Promise.reject(new Error(`Blocked IPC channel: ${String(channel)}`))
    return ipcRenderer.invoke(channel, ...args)
  },
  send(channel, ...args) {
    if (!sendSet.has(channel)) throw new Error(`Blocked IPC channel: ${String(channel)}`)
    ipcRenderer.send(channel, ...args)
  },
  on(channel, listener) {
    if (!eventSet.has(channel)) throw new Error(`Blocked IPC channel: ${String(channel)}`)
    const wrapped = (_e: IpcRendererEvent, payload: unknown) => listener(payload as never)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  },
  pathForFile(file: File) {
    // Only files the user provided (a drop) have a path. Main accepts it in folders:add / docs:addFiles only after
    // this registration, which page script cannot make for a path of its choosing.
    const path = webUtils.getPathForFile(file)
    if (path) ipcRenderer.sendSync(PATH_GRANT_CHANNEL, path)
    return path
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('shelf', bridge)
