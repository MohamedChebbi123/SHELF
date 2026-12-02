// Fixes two listener leaks in epub.js 0.3.93 that keep every closed book alive (its view manager, iframe,
// ResizeObserver and pending promises — measured: one iframe + one observer retained per open/close):
//
// 1. DefaultViewManager/ContinuousViewManager.addEventListeners() register an anonymous
//    `window.addEventListener('unload', fn.bind(this))` that is never removed.
// 2. Stage adds an 'orientationchange' listener but removes 'orientationChange' (wrong case).
//
// The patch records the unload listener when epub.js registers it and removes it when the manager is
// destroyed, and removes the orientation listener on Stage.destroy(). epub.js itself is not modified.
// Vite resolves "epubjs" to its ES sources (package "module" field), so these are the classes the
// rendition actually uses.
import DefaultViewManager from 'epubjs/src/managers/default/index'
import ContinuousViewManager from 'epubjs/src/managers/continuous/index'
import Stage from 'epubjs/src/managers/helpers/stage'

type Listener = EventListenerOrEventListenerObject
interface Patchable {
  addEventListeners?: (...args: unknown[]) => unknown
  destroy?: (...args: unknown[]) => unknown
  __shelfPatched?: boolean
}
interface ManagerInstance {
  __shelfUnload?: Listener[]
}

function patchManager(cls: { prototype: Patchable }): void {
  const proto = cls.prototype
  if (!Object.prototype.hasOwnProperty.call(proto, 'addEventListeners') || proto.__shelfPatched) return
  const add = proto.addEventListeners!
  proto.addEventListeners = function (this: ManagerInstance, ...args: unknown[]) {
    const original = window.addEventListener
    const captured: Listener[] = (this.__shelfUnload ??= [])
    window.addEventListener = function (type: string, listener: Listener, options?: boolean | AddEventListenerOptions) {
      if (type === 'unload') captured.push(listener)
      return original.call(window, type, listener, options)
    } as typeof window.addEventListener
    try {
      return add.apply(this, args)
    } finally {
      window.addEventListener = original
    }
  }
  proto.__shelfPatched = true
}

function patchDestroy(cls: { prototype: Patchable }, cleanup: (self: Record<string, unknown>) => void): void {
  const proto = cls.prototype
  const destroy = proto.destroy
  if (!destroy || (destroy as { __shelf?: boolean }).__shelf) return
  const patched = function (this: Record<string, unknown>, ...args: unknown[]) {
    try {
      return destroy.apply(this, args)
    } finally {
      cleanup(this)
    }
  }
  ;(patched as { __shelf?: boolean }).__shelf = true
  proto.destroy = patched
}

const removeUnload = (self: Record<string, unknown>): void => {
  const list = (self as ManagerInstance).__shelfUnload
  if (!list) return
  for (const l of list) window.removeEventListener('unload', l)
  list.length = 0
}

patchManager(DefaultViewManager as { prototype: Patchable })
patchManager(ContinuousViewManager as { prototype: Patchable })
patchDestroy(DefaultViewManager as { prototype: Patchable }, removeUnload)
// ContinuousViewManager.destroy (if it overrides) still goes through DefaultViewManager.destroy via super;
// patching it too is harmless thanks to the idempotent cleanup.
if (Object.prototype.hasOwnProperty.call((ContinuousViewManager as { prototype: Patchable }).prototype, 'destroy')) {
  patchDestroy(ContinuousViewManager as { prototype: Patchable }, removeUnload)
}
patchDestroy(Stage as { prototype: Patchable }, (self) => {
  const fn = self['orientationChangeFunc'] as Listener | undefined
  if (fn) window.removeEventListener('orientationchange', fn, false)
  const resize = self['resizeFunc'] as Listener | undefined
  if (resize) window.removeEventListener('resize', resize, false)
})

export {}
