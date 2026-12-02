// Links from document content: only http, https and mailto may leave Shelf, and only as a normalized URL.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeUrl, parseExternalUrl } from '../electron/main/services/links'

test('web and email links are accepted and normalized', () => {
  assert.equal(parseExternalUrl('https://example.com/a b')?.href, 'https://example.com/a%20b')
  assert.equal(parseExternalUrl('  http://example.com  ')?.href, 'http://example.com/')
  assert.equal(parseExternalUrl('mailto:someone@example.com')?.protocol, 'mailto:')
  assert.equal(parseExternalUrl('HTTPS://EXAMPLE.COM')?.href, 'https://example.com/')
})

test('dangerous, local and unknown protocols are rejected', () => {
  for (const u of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'ms-settings:privacy',
    'search-ms:query=x',
    'steam://run/1',
    'shelf://app/index.html',
    'blob:https://example.com/x',
    'about:blank',
    'chrome://settings'
  ]) {
    assert.equal(parseExternalUrl(u), null, u)
  }
})

test('malformed, empty, oversized or control-character URLs are rejected', () => {
  for (const u of ['', '   ', 'not a url', 'http://', 'http://exa mple.com', `https://example.com/${'a'.repeat(3000)}`, 'https://example.com/\nhttps://evil.example', 'https://exa\u0000mple.com'] as unknown[]) {
    assert.equal(parseExternalUrl(u), null, JSON.stringify(u))
  }
  assert.equal(parseExternalUrl(42), null)
  assert.equal(parseExternalUrl(undefined), null)
})

test('the confirmation shows the real destination (punycode host, embedded credentials flagged)', () => {
  const idn = describeUrl(parseExternalUrl('https://exаmple.com/')!) // Cyrillic "а"
  assert.match(idn.detail, /xn--/)
  const creds = describeUrl(parseExternalUrl('https://bank.example@evil.example/login')!)
  assert.match(creds.detail, /Site: evil\.example/)
  assert.match(creds.detail, /user name or password/)
})
