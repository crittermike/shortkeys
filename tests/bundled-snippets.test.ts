// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JS_SNIPPETS } from '../src/utils/js-snippets'

afterEach(() => {
  vi.restoreAllMocks()
  document.getElementById('__sk_darkmode')?.remove()
  document.body.innerHTML = ''
})

describe('packaged snippet functions', () => {
  it('runs bundled page tools without evaluating a code string', () => {
    vi.spyOn(globalThis, 'Function').mockImplementation(() => { throw new Error('Dynamic evaluation forbidden') })
    const snippet = JS_SNIPPETS.find(snippet => snippet.id === 'dark-mode')!
    snippet.run()
    expect(document.getElementById('__sk_darkmode')).not.toBeNull()
    snippet.run()
    expect(document.getElementById('__sk_darkmode')).toBeNull()
  })

  it('QR generation sends only the encoded current URL to its documented service', () => {
    JS_SNIPPETS.find(snippet => snippet.id === 'qr-code')!.run()
    const image = document.querySelector('img')!
    const request = new URL(image.src)
    expect(request.origin).toBe('https://api.qrserver.com')
    expect(request.searchParams.get('data')).toBe(location.href)
    image.click()
    expect(document.querySelector('img')).toBeNull()
  })

  it('renders JSON as text rather than interpreting page content as HTML', () => {
    document.body.innerText = JSON.stringify({ payload: '<img src=x onerror=alert(1)>' })
    JS_SNIPPETS.find(snippet => snippet.id === 'json-viewer')!.run()
    expect(document.querySelector('img')).toBeNull()
    expect(document.querySelector('pre')?.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('productivity snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()
  let writeText: ReturnType<typeof vi.fn>
  let alertSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    // jsdom does not implement innerText, which these snippets read
    delete (document.body as { innerText?: string }).innerText
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
      configurable: true,
      get() { return this.textContent },
      set(value: string) { this.textContent = value },
    })
    writeText = vi.fn()
    alertSpy = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    vi.stubGlobal('alert', alertSpy)
  })

  afterEach(() => {
    delete (HTMLElement.prototype as { innerText?: string }).innerText
    delete (navigator as { clipboard?: Clipboard }).clipboard
    vi.unstubAllGlobals()
  })

  it('copy-all-links copies each unique link once', () => {
    document.body.innerHTML = `
      <a href="https://a.example/">A</a>
      <a href="https://b.example/">B</a>
      <a href="https://a.example/">A again</a>
      <a>No href</a>`
    run('copy-all-links')
    expect(writeText).toHaveBeenCalledWith('https://a.example/\nhttps://b.example/')
    expect(alertSpy).toHaveBeenCalledWith('2 links copied!')
  })

  it('extract-emails copies unique addresses', () => {
    document.body.innerHTML = '<p>Mail ann@example.com or bob.smith+x@mail.example.org, or ann@example.com.</p>'
    run('extract-emails')
    expect(writeText).toHaveBeenCalledWith('ann@example.com\nbob.smith+x@mail.example.org')
    expect(alertSpy).toHaveBeenCalledWith('2 emails copied!')
  })

  it('extract-emails reports when the page has no addresses', () => {
    document.body.innerHTML = '<p>Nothing to see here.</p>'
    run('extract-emails')
    expect(writeText).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith('No emails found on this page.')
  })

  it('table-to-csv quotes every cell and doubles embedded quotes', () => {
    document.body.innerHTML = `
      <table>
        <tr><th>a "b"</th><th>c</th></tr>
        <tr><td>1</td><td>2,3</td></tr>
      </table>`
    run('table-to-csv')
    expect(writeText).toHaveBeenCalledWith('"a ""b""","c"\n"1","2,3"')
    expect(alertSpy).toHaveBeenCalledWith('Table copied as CSV (2 rows)')
  })

  it('table-to-csv reports when the page has no table', () => {
    document.body.innerHTML = '<p>No tables</p>'
    run('table-to-csv')
    expect(writeText).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith('No table found')
  })

  it('word-count reports whitespace-separated words and characters', () => {
    document.body.innerText = '  Hello   brave\nnew world  '
    run('word-count')
    expect(alertSpy).toHaveBeenCalledWith('Words: 4\nCharacters: 27')
  })
})
