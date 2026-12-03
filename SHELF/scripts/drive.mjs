// Drives the built Shelf app with Playwright for manual verification.
// Usage: node scripts/drive.mjs <commands-file> [--fresh]
//   Each line of the commands file is one command (see COMMANDS below). '#' starts a comment.
// Env: SHELF_USER_DATA (isolated profile dir, default ./.e2e-profile), SHOTS (screenshot dir, default ./.e2e-shots)
import { _electron as electron } from 'playwright-core'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'

const ROOT = path.resolve(import.meta.dirname, '..')
const PROFILE = process.env.SHELF_USER_DATA || path.join(ROOT, '.e2e-profile')
const SHOTS = process.env.SHOTS || path.join(ROOT, '.e2e-shots')
fs.mkdirSync(SHOTS, { recursive: true })
if (process.argv.includes('--fresh')) fs.rmSync(PROFILE, { recursive: true, force: true })

let app = null
let page = null
const errors = []

const COMMANDS = {
  async launch() {
    const env = { ...process.env, SHELF_USER_DATA: PROFILE }
    delete env.ELECTRON_RUN_AS_NODE
    app = await electron.launch({
      // SHELF_EXE runs the packaged build (e.g. dist/win-unpacked/Shelf.exe) instead of the dev build.
      // require('electron') returns the binary path (downloading it on first use).
      executablePath: process.env.SHELF_EXE || createRequire(import.meta.url)('electron'),
      // SHELF_ARGS adds extra command-line flags (e.g. --safe-mode).
      args: [...(process.env.SHELF_EXE ? [] : [ROOT]), ...(process.env.SHELF_ARGS ? process.env.SHELF_ARGS.split(' ') : [])],
      env,
      timeout: 30_000
    })
    app.process().stdout?.on('data', (d) => process.stdout.write(`[main] ${d}`))
    app.process().stderr?.on('data', (d) => process.stdout.write(`[main:err] ${d}`))
    page = await app.firstWindow()
    page.on('console', (m) => {
      // SHELF_LOG_CONSOLE=1 prints every console message (type, text, argument count).
      if (process.env.SHELF_LOG_CONSOLE) console.log(`[renderer:${m.type()}:${m.args().length}] ${m.text().slice(0, 200)}`)
      // Console arguments are remote handles that keep page objects alive: release them (avoids false leaks).
      for (const a of m.args()) void a.dispose().catch(() => {})
      if (m.type() === 'error' || m.type() === 'warning') {
        errors.push(`${m.type()}: ${m.text()}`)
        console.log(`[renderer:${m.type()}] ${m.text().slice(0, 400)}`)
      }
    })
    page.on('pageerror', (e) => {
      errors.push(`pageerror: ${e.message}`)
      console.log(`[pageerror] ${e.stack ?? e.message}`)
    })
    await page.waitForSelector('aside', { timeout: 20_000 })
    console.log('launched:', page.url())
  },
  async size(arg) {
    const [w, h] = arg.split('x').map(Number)
    await app.evaluate(({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.unmaximize()
      win.setSize(w, h)
    }, [w, h])
    await page.waitForTimeout(300)
  },
  async ss(name) {
    const f = path.join(SHOTS, `${name}.png`)
    await page.screenshot({ path: f })
    console.log('screenshot:', f)
  },
  async click(sel) {
    await page.locator(sel).first().click({ timeout: 5000 })
  },
  async 'click-text'(text) {
    await page.getByText(text, { exact: false }).first().click({ timeout: 5000 })
  },
  async clickat(js) {
    // Evaluates JS returning [x, y] in viewport coordinates, then clicks there with the real mouse.
    const [x, y] = await page.evaluate(js)
    await page.mouse.click(x, y)
  },
  async dblclick(sel) {
    await page.locator(sel).first().dblclick({ timeout: 5000 })
  },
  async rclick(sel) {
    await page.locator(sel).first().click({ button: 'right', timeout: 5000 })
  },
  async hover(sel) {
    await page.locator(sel).first().hover({ timeout: 5000 })
  },
  async press(key) {
    await page.keyboard.press(key)
  },
  async type(text) {
    await page.keyboard.type(text, { delay: 15 })
  },
  async wait(sel) {
    // A locator wait returns no element handle (a retained handle would keep the element alive — false leaks).
    await page.locator(sel).first().waitFor({ state: 'attached', timeout: 15_000 })
  },
  async sleep(ms) {
    await page.waitForTimeout(Number(ms))
  },
  async setval(arg) {
    // setval <selector> => <value>: sets a React-controlled input/select/textarea (incl. range) and fires input+change.
    const i = arg.indexOf(' =>')
    const sel = arg.slice(0, i)
    const value = arg.slice(i + 3).replace(/^ /, '').replace(/\\n/g, '\n')
    await page.locator(sel).first().evaluate((el, v) => {
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, value)
  },
  async dragto(arg) {
    // dragto <source selector> => <target selector>[ @x,y]: HTML5 drag and drop (optional position inside the target).
    const i = arg.indexOf(' => ')
    let target = arg.slice(i + 4)
    let pos
    const m = / @(\d+),(\d+)$/.exec(target)
    if (m) {
      pos = { x: Number(m[1]), y: Number(m[2]) }
      target = target.slice(0, m.index)
    }
    await page.locator(arg.slice(0, i)).first().dragTo(page.locator(target).first(), pos ? { targetPosition: pos } : {})
  },
  async drag(arg) {
    // drag x1,y1 x2,y2: plain mouse drag (pointer events), e.g. resizing a divider.
    const [[x1, y1], [x2, y2]] = arg.split(' ').map((p) => p.split(',').map(Number))
    await page.mouse.move(x1, y1)
    await page.mouse.down()
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 5 })
    await page.mouse.move(x2, y2, { steps: 5 })
    await page.mouse.up()
  },
  async count(arg) {
    // count <Ctor> [<Ctor>…]: live objects per prototype after a full GC (leak hunting), via DevTools protocol.
    const cdp = await page.context().newCDPSession(page)
    // Objects passed to console.* are kept alive by the DevTools session itself (not by the app): drop them first.
    await cdp.send('Runtime.enable')
    await cdp.send('Runtime.discardConsoleEntries')
    await cdp.send('HeapProfiler.collectGarbage')
    const out = {}
    for (const name of arg.split(/\s+/).filter(Boolean)) {
      const { result: proto } = await cdp.send('Runtime.evaluate', { expression: `${name}.prototype` })
      if (!proto.objectId) {
        out[name] = 'n/a'
        continue
      }
      const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId })
      const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function () { return this.length }', returnByValue: true })
      out[name] = result.value
    }
    const { usedSize } = await cdp.send('Runtime.getHeapUsage')
    out.heapMB = Math.round((usedSize / 1048576) * 10) / 10
    await cdp.detach()
    console.log('count ->', JSON.stringify(out))
  },
  async heapsnap(file) {
    // heapsnap <file.heapsnapshot>: full V8 heap snapshot of the renderer (leak hunting).
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('HeapProfiler.collectGarbage')
    const chunks = []
    cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => chunks.push(e.chunk))
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
    fs.writeFileSync(file, chunks.join(''))
    await cdp.detach()
    console.log('heapsnap ->', file)
  },
  async pick(arg) {
    // pick <select selector> => <option label>
    const i = arg.indexOf(' => ')
    await page.locator(arg.slice(0, i)).first().selectOption({ label: arg.slice(i + 4) })
  },
  async eval(js) {
    const r = await page.evaluate(js)
    console.log('eval ->', JSON.stringify(r)?.slice(0, 2000))
  },
  async main(js) {
    // Evaluate in the main process: (electron) => ...
    const fn = new Function('electron', `return (${js})(electron)`)
    const r = await app.evaluate(fn)
    console.log('main ->', JSON.stringify(r)?.slice(0, 2000))
  },
  async grant(p) {
    // folders:add / docs:addFiles accept only paths the user dropped (electron/main/pathGrants.ts). Register one the
    // way the preload does for a drop, from the page's own origin.
    const r = await app.evaluate(({ ipcMain }, [url, path]) => {
      const event = { senderFrame: { url }, returnValue: undefined }
      ipcMain.emit('paths:grant', event, path)
      return event.returnValue
    }, [page.url(), p])
    console.log('grant', p, '->', r)
  },
  async invoke(arg) {
    const [channel, ...rest] = arg.split(' ')
    const args = rest.length ? JSON.parse(rest.join(' ')) : []
    const r = await page.evaluate(([c, a]) => window.shelf.invoke(c, ...a), [channel, args])
    console.log(`invoke ${channel} ->`, JSON.stringify(r)?.slice(0, 1500))
  },
  async idle(timeout) {
    // Wait until scanning/indexing has finished. A bare "idle" line passes '' (not undefined): default it here.
    const limit = Number(timeout) || 120_000
    const start = Date.now()
    await page.waitForTimeout(800)
    for (;;) {
      const s = await page.evaluate(() => window.shelf.invoke('scan:status'))
      if (s.phase === 'idle') {
        console.log('idle after', Date.now() - start, 'ms', JSON.stringify(s))
        return
      }
      if (Date.now() - start > limit) {
        // Diagnostics: what the main process is still waiting on (fs requests, timers, workers…).
        const info = await app.evaluate(() => {
          const counts = {}
          for (const r of process.getActiveResourcesInfo()) counts[r] = (counts[r] ?? 0) + 1
          return counts
        }).catch((e) => String(e))
        console.log('main active resources:', JSON.stringify(info))
        const diag = await app.evaluate(() => (globalThis.__shelfDiagnostics ? globalThis.__shelfDiagnostics() : null)).catch((e) => String(e))
        console.log('scanner diagnostics:', JSON.stringify(diag, null, 1))
        throw new Error('timeout waiting for idle: ' + JSON.stringify(s))
      }
      await page.waitForTimeout(400)
    }
  },
  async text(sel) {
    console.log(await page.evaluate((s) => (s ? document.querySelector(s) : document.body)?.innerText ?? '(null)', sel || null))
  },
  async relaunch() {
    await app.close()
    await COMMANDS.launch()
  },
  async quit() {
    await app?.close().catch(() => {})
    app = null
  }
}

const file = process.argv[2]
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
let failed = false
for (const raw of lines) {
  const line = raw.trim()
  if (!line || line.startsWith('#')) continue
  const sp = line.indexOf(' ')
  const cmd = sp === -1 ? line : line.slice(0, sp)
  const arg = sp === -1 ? '' : line.slice(sp + 1)
  const fn = COMMANDS[cmd]
  if (!fn) {
    console.log('unknown command:', cmd)
    continue
  }
  try {
    await fn(arg)
  } catch (e) {
    failed = true
    console.log(`FAILED ${line}: ${e.message.split('\n')[0]}`)
    if (page) await page.screenshot({ path: path.join(SHOTS, 'failure.png') }).catch(() => {})
    break
  }
}
console.log(`\n${errors.length} renderer console errors/warnings`)
await COMMANDS.quit()
process.exit(failed ? 1 : 0)
