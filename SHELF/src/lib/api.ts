import type { InvokeChannel, InvokeMap } from '@shared/ipc'

/** Typed access to the main process. Error messages are cleaned of Electron's IPC prefix. */
export async function api<K extends InvokeChannel>(
  channel: K,
  ...args: Parameters<InvokeMap[K]>
): Promise<Awaited<ReturnType<InvokeMap[K]>>> {
  try {
    return (await window.shelf.invoke(channel, ...args)) as Awaited<ReturnType<InvokeMap[K]>>
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e)
    throw new Error(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
