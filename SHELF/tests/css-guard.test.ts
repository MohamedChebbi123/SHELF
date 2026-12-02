// The custom-CSS guard is a security boundary: user CSS must never load resources, inject markup or hide Shelf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateCss } from '../src/themes/engine/css-guard'
import { MAX_CUSTOM_CSS } from '../shared/appearance'

const rejected = (css: string): string[] => {
  const r = validateCss(css)
  assert.equal(r.ok, false, `expected rejection of ${JSON.stringify(css)}`)
  return r.errors.map((e) => e.message)
}

test('accepts ordinary styling, nesting at-rules and token overrides', () => {
  for (const css of [
    '',
    ':root { --shelf-accent: #ff8800; --shelf-radius: 14px; }',
    '[data-shelf="page-title"] { letter-spacing: 0.05em; color: rgb(255, 0, 255); }',
    '@media (min-width: 100px) { [data-shelf=brand] { color: red; } }',
    '@supports (display: grid) { a { color: red } }',
    '@keyframes pulse { from { opacity: 1 } to { opacity: 0.5 } }',
    '@layer base, theme;\n@layer theme { a { color: red } }',
    'a::after { content: "url(x)"; }',
    '/* url(https://example.com) in a comment */ a { color: red }'
  ]) {
    const r = validateCss(css)
    assert.equal(r.ok, true, `${css} → ${JSON.stringify(r.errors)}`)
  }
})

test('blocks every way of loading a resource', () => {
  rejected('@import "theme.css";')
  rejected('@import url(https://evil.example/x.css);')
  rejected('body { background: url(https://evil.example/x.png); }')
  rejected('body { background: url(data:image/png;base64,AAAA); }')
  rejected('body { background: URL( "x.png" ); }')
  rejected('a { background-image: image-set("x.png" 1x); }')
  rejected('a { background-image: -webkit-image-set("x.png" 1x); }')
  rejected('a { background: cross-fade(url(a.png), url(b.png), 50%); }')
  rejected('@font-face { font-family: x; src: local(Arial); }')
  rejected('@namespace svg url(http://www.w3.org/2000/svg);')
})

test('blocks script-like constructs, escapes and markup', () => {
  rejected('a { width: expression(alert(1)); }')
  rejected('a { cursor: javascript:alert(1); }')
  rejected('a { behavior: url(x.htc); }')
  rejected('a { -moz-binding: url(x.xml#y); }')
  rejected('body { background: u\\72l(x.png); }')
  rejected('a { background: \\75rl(x) }')
  rejected('</style><script>alert(1)</script>')
  rejected('a { color: red } <img src=x onerror=alert(1)>')
})

test('cannot hide or disable the application or its dialogs', () => {
  rejected('[data-shelf=app] { display: none; }')
  rejected('body { opacity: 0; }')
  rejected('html { visibility: hidden }')
  rejected('* { pointer-events: none }')
  rejected(':root { filter: blur(40px) }')
  rejected('#root { transform: scale(0) }')
  rejected('[data-shelf=dialog] { visibility: hidden; }')
  rejected('[role="alertdialog"] { display: none }')
  rejected('[data-shelf="recovery"] { opacity: 0 }')
})

test('selector checks cannot be bypassed with quotes, spaces, case, operators or wrappers', () => {
  for (const sel of [
    '[data-shelf="app"]',
    "[data-shelf='app']",
    '[ data-shelf = "app" ]',
    '[data-shelf="APP" i]',
    'div[data-shelf=app]',
    ':is([data-shelf=app])',
    ':where(body)',
    'HTML',
    'body:hover'
  ]) {
    rejected(`${sel} { display: none }`)
  }
  for (const sel of ['[role="dialog"]', "[role='alertdialog']", '[ role = dialog ]', '[role^=dia]', '[role*=alert]', '[role]', '[data-shelf$=log]', '[data-shelf^="rec"]', '[data-shelf]', ':is([data-shelf=overlay])', 'div > [data-shelf="dialog" i]']) {
    rejected(`${sel} { color: red }`)
  }
  // Ordinary hooks stay customizable.
  assert.equal(validateCss('[data-shelf="nav-item"] { opacity: 0.8 } [data-shelf^=nav] { color: red }').ok, true)
})

test('only allows known at-rules and well-formed blocks', () => {
  rejected('@charset "utf-8";')
  rejected('@page { margin: 0 }')
  rejected('@document url-prefix() { a { color: red } }')
  rejected('a { color: red;')
  rejected('a { color: red; }}')
  rejected('/* never closed')
  rejected('a { content: "never closed }')
})

test('enforces the size limit', () => {
  const big = 'a{color:red}\n'.repeat(Math.ceil(MAX_CUSTOM_CSS / 13) + 10)
  assert.match(rejected(big)[0], /limited/)
})
