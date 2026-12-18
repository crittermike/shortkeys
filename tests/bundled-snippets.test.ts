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

describe('content snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()

  it('extract-headings alerts an outline indented two spaces per heading level', () => {
    document.body.innerHTML = '<h1> Title </h1><h2>Section</h2><h3>Detail</h3>'
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    run('extract-headings')
    expect(alert).toHaveBeenCalledWith('Page Outline:\n\nTitle\n  Section\n    Detail')
  })

  describe('copy-all-links', () => {
    const stubClipboard = () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
      return writeText
    }

    it('leaves the clipboard alone and says so when the page has no links', () => {
      document.body.innerHTML = '<p></p>'
      const writeText = stubClipboard()
      const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
      run('copy-all-links')
      expect(writeText).not.toHaveBeenCalled()
      expect(alert).toHaveBeenCalledWith('No links found on this page.')
    })

    it('uses the singular for one link and the plural for several', () => {
      const writeText = stubClipboard()
      const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
      document.body.innerHTML = '<a href="https://a.test/">a</a>'
      run('copy-all-links')
      expect(writeText).toHaveBeenLastCalledWith('https://a.test/')
      expect(alert).toHaveBeenLastCalledWith('1 link copied!')

      document.body.innerHTML = '<a href="https://a.test/">a</a><a href="https://b.test/">b</a>'
      run('copy-all-links')
      expect(writeText).toHaveBeenLastCalledWith('https://a.test/\nhttps://b.test/')
      expect(alert).toHaveBeenLastCalledWith('2 links copied!')
    })
  })

  it('word-count reports zero words for whitespace-only text', () => {
    Object.defineProperty(document.body, 'innerText', { configurable: true, value: '   ' })
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    run('word-count')
    expect(alert).toHaveBeenCalledWith('Words: 0\nCharacters: 3')
    delete (document.body as { innerText?: string }).innerText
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

    it.each([[500, 800], [800, 800]])('appends one bar at scaleX(0) when the page is not scrollable (scrollHeight %i, innerHeight %i)', (scrollHeight, innerHeight) => {
      setPage(scrollHeight, innerHeight, 0)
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
    expect(orphan.childElementCount).toBe(0)
    expect(document.body.querySelectorAll('div')).toHaveLength(1)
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

describe('developer snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()
  let alertSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    alertSpy = vi.fn()
    vi.stubGlobal('alert', alertSpy)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('show-grid outlines every element', () => {
    document.body.innerHTML = '<main><p><span>x</span></p></main>'
    const expected = document.createElement('div').style
    expected.outline = '1px solid rgba(255,0,0,0.2)'
    run('show-grid')
    const elements = document.querySelectorAll<HTMLElement>('*')
    expect(elements.length).toBeGreaterThan(3)
    for (const el of elements) {
      expect(el.style.outline).toBe(expected.outline)
      expect(el.style.outlineOffset).toBe('-1px')
    }
  })

  it('clear-storage empties both storages, expires cookies and names the host', () => {
    localStorage.setItem('a', '1')
    sessionStorage.setItem('b', '2')
    document.cookie = 'c=3;path=/'
    document.cookie = 'd=4;path=/'
    expect(document.cookie).toContain('c=3')

    run('clear-storage')

    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
    expect(alertSpy).toHaveBeenCalledWith('Storage and cookies cleared for ' + location.hostname)
  })

  it('perf-metrics reports load time, DOM element count and resource count', () => {
    // jsdom does not implement PerformanceNavigationTiming
    class NavigationTiming { startTime = 10; loadEventEnd = 1244.6 }
    vi.stubGlobal('PerformanceNavigationTiming', NavigationTiming)
    document.body.innerHTML = '<div><p></p></div>'
    vi.spyOn(performance, 'getEntriesByType').mockImplementation((type: string) =>
      (type === 'resource' ? [{}, {}, {}] : [new NavigationTiming()]) as unknown as PerformanceEntryList)
    const elements = document.querySelectorAll('*').length

    run('perf-metrics')

    expect(alertSpy).toHaveBeenCalledWith(`Page Load: 1235ms\nDOM Elements: ${elements}\nResources: 3`)
  })

  it('perf-metrics reports 0ms load time when there is no navigation entry', () => {
    vi.stubGlobal('PerformanceNavigationTiming', class {})
    document.body.innerHTML = '<div></div>'
    vi.spyOn(performance, 'getEntriesByType').mockImplementation((type: string) =>
      (type === 'resource' ? [{}, {}] : []) as unknown as PerformanceEntryList)
    const elements = document.querySelectorAll('*').length

    run('perf-metrics')

    expect(alertSpy).toHaveBeenCalledWith(`Page Load: 0ms\nDOM Elements: ${elements}\nResources: 2`)
  })

  it('log-events logs a dispatched click with its target', () => {
    const added: [string, EventListenerOrEventListenerObject][] = []
    const add = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      added.push([type, listener])
      add(type, listener, options)
    })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    document.body.innerHTML = '<button>Go</button>'
    const button = document.querySelector('button')!

    try {
      run('log-events')
      expect(log).toHaveBeenCalledWith('Logging events:', expect.stringContaining('click'))
      log.mockClear()
      button.click()
      expect(log).toHaveBeenCalledWith('%cclick', 'color:cyan;font-weight:bold', button)
    } finally {
      added.forEach(([type, listener]) => document.removeEventListener(type, listener, true))
    }
  })

  it('json-viewer alerts and leaves the page unchanged for non-JSON content', () => {
    document.body.innerHTML = '<p>Not JSON</p>'
    // jsdom does not implement innerText; shim it so the snippet parses the page text
    Object.defineProperty(document.body, 'innerText', {
      configurable: true,
      get() { return this.textContent },
    })
    const parse = vi.spyOn(JSON, 'parse')
    try {
      run('json-viewer')
      expect(parse).toHaveBeenCalledWith('Not JSON')
      expect(alertSpy).toHaveBeenCalledWith('No valid JSON found on this page.')
      expect(document.body.innerHTML).toBe('<p>Not JSON</p>')
    } finally {
      delete (document.body as { innerText?: string }).innerText
    }
  })
})

describe('page tools snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()

  afterEach(() => {
    document.body.removeAttribute('style')
  })

  it.each([
    ['<article>', '<nav>Menu</nav><article><p>Story</p></article><footer>Foot</footer>'],
    ['[role="main"]', '<nav>Menu</nav><div role="main"><p>Story</p></div><footer>Foot</footer>'],
    ['<main>', '<nav>Menu</nav><main><p>Story</p></main><footer>Foot</footer>'],
  ])('reader-mode keeps only the content of %s in a single reading container', (_, html) => {
    document.body.innerHTML = html
    run('reader-mode')
    expect(document.body.children).toHaveLength(1)
    const container = document.body.firstElementChild as HTMLElement
    expect(container.tagName).toBe('DIV')
    expect(container.style.maxWidth).toBe('700px')
    expect(container.innerHTML).toBe('<p>Story</p>')
    expect(document.body.textContent).not.toContain('Menu')
    expect(document.body.textContent).not.toContain('Foot')
  })

  it('reader-mode prefers <article> over [role="main"] and <main>', () => {
    document.body.innerHTML = '<main><p>Main</p></main><div role="main"><p>Role</p></div><article><p>Article</p></article>'
    run('reader-mode')
    expect(document.body.firstElementChild!.innerHTML).toBe('<p>Article</p>')
  })

  it('reader-mode falls back to the whole body', () => {
    document.body.innerHTML = '<p>One</p><p>Two</p>'
    run('reader-mode')
    expect(document.body.children).toHaveLength(1)
    expect(document.body.firstElementChild!.innerHTML).toBe('<p>One</p><p>Two</p>')
  })

  it('hide-sticky hides fixed and sticky elements and leaves static ones visible', () => {
    document.body.innerHTML = '<header style="position:fixed">Nav</header><div style="position:sticky">Bar</div><p>Text</p><span style="position:relative">Rel</span>'
    const [fixed, sticky, plain, relative] = document.body.children as unknown as HTMLElement[]
    run('hide-sticky')
    expect(fixed.style.display).toBe('none')
    expect(sticky.style.display).toBe('none')
    expect(plain.style.display).toBe('')
    expect(relative.style.display).toBe('')
  })

  it('bigger-text scales the computed font size by 1.2', () => {
    document.body.innerHTML = '<p style="font-size:20px">Text</p>'
    run('bigger-text')
    expect(document.querySelector('p')!.style.fontSize).toBe('24px')
  })

  it('bigger-text leaves elements with a zero or unparseable font size untouched', () => {
    document.body.innerHTML = '<p id="zero">Zero</p><p id="nan">NaN</p><p id="scaled">Scaled</p>'
    const sizes: Record<string, string> = { zero: '0px', nan: 'inherit', scaled: '10px' }
    const getComputedStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
      const size = sizes[el.id]
      return size === undefined ? getComputedStyle(el) : ({ fontSize: size } as CSSStyleDeclaration)
    })

    run('bigger-text')

    expect(document.getElementById('zero')!.style.fontSize).toBe('')
    expect(document.getElementById('nan')!.style.fontSize).toBe('')
    expect(document.getElementById('scaled')!.style.fontSize).toBe('12px')
  })

  it('highlight-links gives every link a yellow background', () => {
    document.body.innerHTML = '<a href="/a">A</a><p><a href="/b">B</a></p><a>C</a>'
    run('highlight-links')
    const links = document.querySelectorAll('a')
    expect(links).toHaveLength(3)
    for (const a of links) {
      expect(a.style.background).toContain('rgb(255, 235, 59)')
      expect(a.style.color).toBe('rgb(0, 0, 0)')
    }
  })

  it('edit-page toggles designMode on and off', () => {
    document.designMode = 'off'
    try {
      run('edit-page')
      expect(document.designMode).toBe('on')
      run('edit-page')
      expect(document.designMode).toBe('off')
    } finally {
      document.designMode = 'off'
    }
  })
})

describe('media snippets', () => {
  const run = (id: string) => JS_SNIPPETS.find(snippet => snippet.id === id)!.run()
  let alertSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    alertSpy = vi.fn()
    vi.stubGlobal('alert', alertSpy)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pip requests picture-in-picture on the first video only', () => {
    document.body.innerHTML = '<video id="a"></video><video id="b"></video>'
    const [first, second] = document.querySelectorAll('video')
    const firstPip = vi.fn()
    const secondPip = vi.fn()
    Object.assign(first, { requestPictureInPicture: firstPip })
    Object.assign(second, { requestPictureInPicture: secondPip })
    run('pip')
    expect(firstPip).toHaveBeenCalledOnce()
    expect(secondPip).not.toHaveBeenCalled()
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('pip alerts when the page has no video', () => {
    document.body.innerHTML = '<audio></audio>'
    run('pip')
    expect(alertSpy).toHaveBeenCalledWith('No video found on this page.')
  })

  it('video-speed sets every video to 2x and leaves audio alone', () => {
    document.body.innerHTML = '<video></video><div><video></video></div><audio></audio>'
    run('video-speed')
    for (const video of document.querySelectorAll('video')) expect(video.playbackRate).toBe(2)
    expect(document.querySelector('audio')!.playbackRate).toBe(1)
  })

  describe('download-images', () => {
    let writeText: ReturnType<typeof vi.fn>

    beforeEach(() => {
      writeText = vi.fn()
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    })

    afterEach(() => {
      delete (navigator as { clipboard?: Clipboard }).clipboard
    })

    it('copies deduplicated image URLs one per line and alerts the count', () => {
      document.body.innerHTML = '<img src="https://example.com/a.png"><img src="https://example.com/b.png"><img src="https://example.com/a.png"><img alt="no src">'
      run('download-images')
      expect(writeText).toHaveBeenCalledWith('https://example.com/a.png\nhttps://example.com/b.png')
      expect(alertSpy).toHaveBeenCalledWith('2 image URLs copied!')
    })

    it('alerts and skips the clipboard when the page has no images', () => {
      document.body.innerHTML = '<img alt="no src"><p>text</p>'
      run('download-images')
      expect(writeText).not.toHaveBeenCalled()
      expect(alertSpy).toHaveBeenCalledWith('No images found on this page.')
    })
  })

  it('audio-visualizer alerts volume, muted state and speed for each media element', () => {
    document.body.innerHTML = '<video></video><audio></audio>'
    const [video, audio] = document.querySelectorAll<HTMLMediaElement>('video,audio')
    video.volume = 0.456
    video.playbackRate = 1.5
    audio.muted = true
    run('audio-visualizer')
    expect(alertSpy.mock.calls).toEqual([
      ['Media #1: volume=46%, muted=false, speed=1.5x'],
      ['Media #2: volume=100%, muted=true, speed=1x'],
    ])
  })
})
