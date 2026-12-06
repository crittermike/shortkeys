// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('content snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()

  it('extract-headings alerts an outline indented two spaces per heading level', () => {
    document.body.innerHTML = '<h1> Title </h1><h2>Section</h2><h3>Detail</h3>'
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    run('extract-headings')
    expect(alert).toHaveBeenCalledWith('Page Outline:\n\nTitle\n  Section\n    Detail')
  })

  describe('scroll-progress', () => {
    let listeners: EventListenerOrEventListenerObject[]

    const setPage = (scrollHeight: number, innerHeight: number, scrollY: number) => {
      Object.defineProperty(document.body, 'scrollHeight', { configurable: true, value: scrollHeight })
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(innerHeight)
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(scrollY)
    }

    const runAndCapture = () => {
      listeners = []
      const add = window.addEventListener.bind(window)
      vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
        if (type === 'scroll') listeners.push(listener)
        add(type, listener, options)
      })
      run('scroll-progress')
    }

    afterEach(() => {
      listeners.forEach(listener => window.removeEventListener('scroll', listener))
      delete (document.body as { scrollHeight?: number }).scrollHeight
    })

    it('appends one bar at scaleX(0) when the page is not scrollable', () => {
      setPage(500, 800, 0)
      runAndCapture()
      const bars = document.body.querySelectorAll('div')
      expect(bars).toHaveLength(1)
      expect(bars[0].style.transform).toBe('scaleX(0)')
    })

    it('updates the bar on scroll and clamps progress to [0, 1]', () => {
      setPage(2000, 1000, 0)
      runAndCapture()
      const bar = document.body.querySelector('div')!
      expect(bar.style.transform).toBe('scaleX(0)')

      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(250)
      window.dispatchEvent(new Event('scroll'))
      expect(bar.style.transform).toBe('scaleX(0.25)')

      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(5000)
      window.dispatchEvent(new Event('scroll'))
      expect(bar.style.transform).toBe('scaleX(1)')

      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(-100)
      window.dispatchEvent(new Event('scroll'))
      expect(bar.style.transform).toBe('scaleX(0)')
    })
  })

  it('show-image-sizes labels images that have a parent with their natural size', () => {
    document.body.innerHTML = '<figure><img></figure>'
    const img = document.querySelector('img')!
    Object.defineProperty(img, 'naturalWidth', { value: 640 })
    Object.defineProperty(img, 'naturalHeight', { value: 480 })
    const orphan = document.createElement('img')
    const all = document.querySelectorAll.bind(document)
    vi.spyOn(document, 'querySelectorAll').mockImplementation((selector: string) =>
      selector === 'img' ? ([img, orphan] as unknown as NodeListOf<Element>) : all(selector))

    run('show-image-sizes')

    const figure = document.querySelector('figure')!
    expect(figure.lastElementChild?.textContent).toBe('640×480')
    expect(figure.style.position).toBe('relative')
    expect(orphan.style.position).toBe('')
  })

  it('remove-images hides every media element type', () => {
    document.body.innerHTML = '<img><picture></picture><svg></svg><video></video><canvas></canvas><p>text</p>'
    run('remove-images')
    for (const tag of ['img', 'picture', 'svg', 'video', 'canvas']) {
      expect((document.querySelector(tag) as HTMLElement).style.display).toBe('none')
    }
    expect(document.querySelector('p')!.style.display).toBe('')
  })
})
