import { test, expect } from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'
import { openOptions, addShortcut, openDetails, save } from './support/options-ui'
import { CONTROL, seedChrome, waitForBindings, flush, scroll } from './support/keys'
import { serviceWorker } from './support/chrome'

async function openPage(context: BrowserContext, url: string) {
  const page = await context.newPage()
  await page.goto(url)
  await page.bringToFront()
  await waitForBindings(page)
  return page
}

async function activeTabUrl(context: BrowserContext) {
  return (await serviceWorker(context)).evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    return tab?.url
  })
}

async function tabUrls(context: BrowserContext) {
  return (await serviceWorker(context)).evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url || t.pendingUrl))
}

test.beforeEach(async ({ context }) => {
  await seedChrome(context, [CONTROL])
})

test('a shortcut created in options fires on a page and persists', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await addShortcut(options, { key: 'j', action: 'Scroll down', label: 'Down' })
  await save(options)
  await options.reload()
  await expect(options.locator('.shortcut-label-title').last()).toHaveValue('Down')

  const page = await openPage(context, server.url('/scroll'))
  await page.keyboard.press('j')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('saving updates open tabs without a reload, and disabled shortcuts stop firing', async ({ context, extensionId, server }) => {
  const page = await openPage(context, server.url('/scroll'))
  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'j', action: 'Scroll down' })
  await save(options)

  await page.bringToFront()
  await expect.poll(async () => {
    await page.keyboard.press('j')
    return (await scroll(page)).y
  }).toBeGreaterThan(0)

  await card.locator('.toggle').first().click()
  await save(options)
  await page.bringToFront()
  await page.evaluate(() => scrollTo(0, 0))
  // The refresh is async; wait until the disabled key is ignored, then confirm it stays ignored.
  await expect.poll(async () => {
    await page.evaluate(() => scrollTo(0, 0))
    await page.keyboard.press('j')
    await flush(page)
    return (await scroll(page)).y
  }).toBe(0)
})

test('navigation shortcuts go to a configured URL and back', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'g', action: 'Go to URL' })
  const details = await openDetails(card)
  await details.locator('input.field-input').first().fill(server.url('/b'))
  await addShortcut(options, { key: 'h', action: 'Go back' })
  await save(options)

  const page = await openPage(context, server.url('/a'))
  await page.keyboard.press('g')
  await expect(page).toHaveURL(server.url('/b'))
  await waitForBindings(page)
  await page.keyboard.press('h')
  await expect(page).toHaveURL(server.url('/a'))
})

test('tab shortcuts open, switch and close tabs', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await addShortcut(options, { key: 't', action: 'New tab' })
  await addShortcut(options, { key: 'x', action: 'Close tab' })
  await addShortcut(options, { key: 'n', action: 'Next tab' })
  await addShortcut(options, { key: 'p', action: 'Previous tab' })
  await save(options)
  await options.close()

  const a = await openPage(context, server.url('/a'))
  const b = await openPage(context, server.url('/b'))
  await a.bringToFront()
  await expect.poll(() => activeTabUrl(context)).toBe(server.url('/a'))

  await a.keyboard.press('n')
  await expect.poll(() => activeTabUrl(context)).toBe(server.url('/b'))
  await b.keyboard.press('p')
  await expect.poll(() => activeTabUrl(context)).toBe(server.url('/a'))

  const before = await tabUrls(context)
  await a.keyboard.press('t')
  await expect.poll(async () => (await tabUrls(context)).length).toBe(before.length + 1)
  expect(await activeTabUrl(context)).toMatch(/^chrome:\/\/new/)

  await b.bringToFront()
  // The tab can close before keyup is delivered.
  await b.keyboard.press('x').catch((error) => {
    if (!b.isClosed()) throw error
  })
  await expect.poll(() => tabUrls(context)).not.toContain(server.url('/b'))
  expect(await tabUrls(context)).toHaveLength(before.length)
})

test('custom JavaScript runs in the page', async ({ context, extensionId, server }) => {
  const extensions = await context.newPage()
  await extensions.goto('chrome://extensions')
  await extensions.evaluate(
    // @ts-expect-error developerPrivate is only exposed to chrome://extensions
    (id) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }),
    extensionId,
  )
  await extensions.close()

  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'k', action: 'Run custom JavaScript' })
  await openDetails(card)
  await options.locator('.shortcut-details .cm-content').click()
  await options.keyboard.insertText("document.body.dataset.shortkeys = 'ran'")
  await save(options)

  const page = await openPage(context, server.url('/a'))
  await expect.poll(async () => {
    await page.keyboard.press('k')
    return page.evaluate(() => document.body.dataset.shortkeys)
  }).toBe('ran')
})

test('Open bookmark runs a bookmarklet in the page and still opens regular bookmarks', async ({ context, extensionId, server }) => {
  const extensions = await context.newPage()
  await extensions.goto('chrome://extensions')
  await extensions.evaluate(
    // @ts-expect-error developerPrivate is only exposed to chrome://extensions
    (id) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }),
    extensionId,
  )
  await extensions.close()

  const worker = await serviceWorker(context)
  await worker.evaluate(async (siteUrl) => {
    // Passes the service worker's parse check but has an early error the browser rejects.
    await chrome.bookmarks.create({ title: 'broken', url: 'javascript:let x; let x;' })
    await chrome.bookmarks.create({ title: 'bm', url: "javascript:document.body.dataset.ran='1';void 0" })
    await chrome.bookmarks.create({ title: 'site', url: siteUrl })
  }, server.url('/b'))
  await seedChrome(context, [
    CONTROL,
    { id: 'broken', key: 'x', action: 'openbookmark', bookmark: 'broken' },
    { id: 'bookmarklet', key: 'b', action: 'openbookmark', bookmark: 'bm' },
    { id: 'regular', key: 'r', action: 'openbookmark', bookmark: 'site' },
  ])
  // Registered user scripts only inject into pages loaded afterwards.
  await expect.poll(() => worker.evaluate(async () =>
    (await chrome.userScripts.getScripts()).some((s) => s.js?.some((js) => js.code?.includes(JSON.stringify(JSON.stringify(['bookmarklet']))))),
  )).toBe(true)

  const page = await openPage(context, server.url('/a'))
  await page.keyboard.press('b')
  await expect.poll(() => page.evaluate(() => document.body.dataset.ran)).toBe('1')
  expect(page.url()).toBe(server.url('/a'))

  await page.keyboard.press('r')
  await expect(page).toHaveURL(server.url('/b'))
})

test('bookmark shortcut saves to its selected folder and unbookmarks the page', async ({ context, extensionId, server }) => {
  const worker = await serviceWorker(context)
  const folderId = await worker.evaluate(async () => {
    const root = (await chrome.bookmarks.getTree())[0].children![0]
    return (await chrome.bookmarks.create({ parentId: root.id, title: 'Research' })).id
  })
  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'b', action: 'Bookmark/unbookmark page' })
  const details = await openDetails(card)
  const folder = details.getByLabel('Bookmark folder')
  await expect(folder).toHaveValue('')
  await expect(folder.locator('option', { hasText: 'Research' })).toHaveCount(1)
  await folder.selectOption(folderId)
  await save(options)
  await options.reload()
  await openDetails(options.locator('.shortcut-card').last())
  await expect(options.getByLabel('Bookmark folder')).toHaveValue(folderId)

  const page = await openPage(context, server.url('/a'))
  await page.keyboard.press('b')
  await expect.poll(() => worker.evaluate(async url =>
    (await chrome.bookmarks.search({ url })).map(bookmark => bookmark.parentId), server.url('/a')),
  ).toEqual([folderId])
  await page.keyboard.press('b')
  await expect.poll(() => worker.evaluate(async url =>
    (await chrome.bookmarks.search({ url })).length, server.url('/a')),
  ).toBe(0)
})

test('a macro runs each of its steps', async ({ context, server }) => {
  await seedChrome(context, [
    CONTROL,
    {
      id: 'macro', key: 'm', action: 'macro',
      macroSteps: [{ action: 'scrolldown' }, { action: 'scrollright', delay: 100 }],
    },
  ])
  const page = await openPage(context, server.url('/scroll'))
  await page.keyboard.press('m')
  await expect.poll(async () => { const s = await scroll(page); return s.x > 0 && s.y > 0 }).toBe(true)
})

test('a macro runs its JavaScript step and later steps', async ({ context, extensionId, server }) => {
  const extensions = await context.newPage()
  await extensions.goto('chrome://extensions')
  await extensions.evaluate(
    // @ts-expect-error developerPrivate is only exposed to chrome://extensions
    (id) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }),
    extensionId,
  )
  await extensions.close()

  await seedChrome(context, [
    CONTROL,
    {
      id: 'macro-js', key: 'm', action: 'macro',
      macroSteps: [{ action: 'javascript', code: "document.body.dataset.ran = '1'" }, { action: 'scrolldown' }],
    },
  ])
  const page = await openPage(context, server.url('/scroll'))
  await expect.poll(async () => {
    await page.keyboard.press('m')
    return page.evaluate(() => document.body.dataset.ran)
  }).toBe('1')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('a trigger shortcut fires the shortcut it points to', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await addShortcut(options, { key: 'j', action: 'Scroll down' })
  const card = await addShortcut(options, { key: 't', action: 'Trigger another shortcut' })
  const details = await openDetails(card)
  await details.locator('input.shortcut-input').fill('j')
  await save(options)

  const page = await openPage(context, server.url('/scroll'))
  await page.keyboard.press('t')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('per-shortcut site rules limit where a shortcut fires', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'j', action: 'Scroll down' })
  const details = await openDetails(card)
  await details.locator('.seg-btn', { hasText: 'Only on' }).click()
  await details.locator('textarea.site-patterns').fill(`*localhost:${server.port}*`)
  await save(options)

  const allowed = await openPage(context, server.url('/scroll'))
  await allowed.keyboard.press('j')
  await expect.poll(async () => (await scroll(allowed)).y).toBeGreaterThan(0)

  const blocked = await openPage(context, server.altUrl('/scroll'))
  await blocked.keyboard.press('j')
  await flush(blocked)
  expect((await scroll(blocked)).y).toBe(0)
})

test('group site rules disable every shortcut in the group', async ({ context, extensionId, server }) => {
  await seedChrome(context, [CONTROL, { id: 'down', key: 'j', action: 'scrolldown', group: 'Work' }])
  const options = await openOptions(context, extensionId)
  const group = options.locator('.group-header', { has: options.locator('.group-name', { hasText: 'Work' }) })
  await group.locator('.group-menu-wrap .btn-icon').click()
  await group.locator('.group-menu-item', { hasText: 'Site rules' }).click()
  const deactivateOn = options.locator('.group-site-panel .group-site-textarea').nth(1)
  await deactivateOn.fill('127.0.0.1')
  await deactivateOn.blur()
  await expect(options.locator('.group-site-indicator')).toBeVisible()

  const blocked = await openPage(context, server.altUrl('/scroll'))
  await blocked.keyboard.press('j')
  await flush(blocked)
  expect((await scroll(blocked)).y).toBe(0)

  const allowed = await openPage(context, server.url('/scroll'))
  await allowed.keyboard.press('j')
  await expect.poll(async () => (await scroll(allowed)).y).toBeGreaterThan(0)
})

test('shortcuts are ignored while typing unless enabled for inputs', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await addShortcut(options, { key: 'j', action: 'Scroll down' })
  const dark = await addShortcut(options, { key: 'alt+d', action: 'Toggle dark mode' })
  const details = await openDetails(dark)
  await details.locator('.toggle-row-inline .toggle').click()
  await save(options)

  const page: Page = await openPage(context, server.url('/form'))
  for (const target of ['#text', '#area', '#editable', '#box']) {
    await page.focus(target)
    await page.keyboard.press('j')
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await flush(page)
    expect((await scroll(page)).y, target).toBe(0)
  }
  await expect(page.locator('#text')).toHaveValue('j')

  await page.focus('#text')
  await page.keyboard.press('Alt+KeyD')
  await expect(page.locator('#__shortkeys-darkmode')).toBeAttached()
})

test('type text into field inserts at the caret of the focused input', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  const card = await addShortcut(options, { key: 'alt+i', action: 'Type text into field' })
  const details = await openDetails(card)
  await details.getByPlaceholder('Text to type into the focused field…').fill('hello')
  await details.locator('.toggle-row-inline', { hasText: 'Active in form inputs' }).locator('.toggle').click()
  await save(options)

  const page = await openPage(context, server.url('/form'))
  await page.focus('#text')
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#text')!
    input.value = 'ab'
    input.setSelectionRange(1, 1)
  })
  await page.keyboard.press('Alt+KeyI')
  await expect(page.locator('#text')).toHaveValue('ahellob')
})

test('sequence shortcuts respect "Active in inputs" (#1358)', async ({ context, server }) => {
  await seedChrome(context, [
    CONTROL,
    { id: 'seq-down', key: 'g j', action: 'scrolldown' },
    { id: 'seq-dark', key: 'g d', action: 'toggledarkmode', activeInInputs: true },
  ])
  const page = await openPage(context, server.url('/form'))

  await page.focus('#area')
  await page.keyboard.press('g')
  await page.keyboard.press('j')
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await flush(page)
  expect((await scroll(page)).y).toBe(0)

  await page.focus('#area')
  await page.keyboard.press('g')
  await page.keyboard.press('d')
  await expect(page.locator('#__shortkeys-darkmode')).toBeAttached()
})

test('dark mode toggles on and back off', async ({ context, server }) => {
  await seedChrome(context, [CONTROL, { id: 'dark', key: 'alt+d', action: 'toggledarkmode' }])
  const page = await openPage(context, server.url('/a'))
  const htmlFilter = () => page.evaluate(() => getComputedStyle(document.documentElement).filter)

  await page.keyboard.press('Alt+KeyD')
  await expect(page.locator('#__shortkeys-darkmode')).toBeAttached()
  await expect.poll(htmlFilter).toContain('invert')

  await page.keyboard.press('Alt+KeyD')
  await expect(page.locator('#__shortkeys-darkmode')).not.toBeAttached()
  await expect.poll(htmlFilter).toBe('none')
})

test('the cheat sheet lists enabled shortcuts and closes with Escape or a backdrop click', async ({ context, server }) => {
  await seedChrome(context, [
    CONTROL,
    { id: 'sheet', key: 'alt+k', action: 'showcheatsheet' },
    { id: 'down', key: 'j', action: 'scrolldown', label: 'Down' },
    { id: 'off', key: 'u', action: 'scrollup', label: 'Disabled up', enabled: false },
  ])
  const page = await openPage(context, server.url('/scroll'))
  const sheet = page.locator('#__shortkeys-cheatsheet')

  await page.keyboard.press('Alt+KeyK')
  await expect(sheet).toBeAttached()
  await expect(sheet).toContainText('Down')
  await expect(sheet).not.toContainText('Disabled up')

  await page.keyboard.press('Escape')
  await expect(sheet).not.toBeAttached()

  await page.keyboard.press('Alt+KeyK')
  await expect(sheet).toBeAttached()
  await page.mouse.click(5, 5)
  await expect(sheet).not.toBeAttached()
})

test('the cheat sheet shows shortcuts under their group headings', async ({ context, server }) => {
  await seedChrome(context, [
    CONTROL,
    { id: 'sheet', key: 'alt+k', action: 'showcheatsheet' },
    { id: 'down', key: 'j', action: 'scrolldown', label: 'Down', group: 'Reading' },
  ])
  const page = await openPage(context, server.url('/scroll'))
  const sheet = page.locator('#__shortkeys-cheatsheet')

  await page.keyboard.press('Alt+KeyK')
  const headings = sheet.getByRole('heading', { level: 2 })
  await expect(headings).toHaveText(['My Shortcuts', 'Reading'])
  await expect(sheet).toContainText('Down')
})

test('same-tab link hints open the chosen link in place and Escape cancels them (#1374)', async ({ context, server }) => {
  await seedChrome(context, [CONTROL, { id: 'hints', key: 'f', action: 'linkhints' }])
  const page = await openPage(context, server.url('/a'))
  const overlay = page.locator('[data-shortkeys-hints]')
  const pagesBefore = context.pages().length

  await page.keyboard.press('f')
  const hint = overlay.locator('[data-hint-label]')
  await expect(hint).toHaveCount(1)
  await page.keyboard.type((await hint.getAttribute('data-hint-label'))!)
  await expect(page).toHaveURL(server.url('/b'))
  expect(context.pages()).toHaveLength(pagesBefore)
  expect(await tabUrls(context)).not.toContain(server.url('/a'))

  await page.goBack()
  await expect(page).toHaveURL(server.url('/a'))
  await waitForBindings(page)
  await page.keyboard.press('f')
  await expect(overlay).toBeAttached()
  await page.keyboard.press('Escape')
  await expect(overlay).not.toBeAttached()
  // The control key would be swallowed if hint mode were still capturing keys.
  await flush(page)
  await expect(page).toHaveURL(server.url('/a'))
})

test('shortcuts fire when the focused page element stops key events (#1063)', async ({ context, server }) => {
  await seedChrome(context, [CONTROL, { id: 'down', key: 'down', action: 'scrolldown' }])
  const page = await openPage(context, server.url('/swallow'))
  await page.focus('#map')
  await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('character shortcuts fire when the focused page element cancels keydown (#1063)', async ({ context, server }) => {
  await seedChrome(context, [CONTROL, { id: 'down', key: 'j', action: 'scrolldown' }])
  const page = await openPage(context, server.url('/swallow'))
  await page.focus('#map')
  await page.keyboard.press('j')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('imported shortcuts fire', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await options.locator('.tab-btn', { hasText: 'Import' }).click()
  await options.locator('.json-textarea').fill(JSON.stringify([{ key: 'j', action: 'scrolldown', label: 'Imported' }]))
  await options.locator('.btn-primary', { hasText: 'Import JSON' }).click()
  await expect(options.locator('.toast')).toBeVisible()

  const page = await openPage(context, server.url('/scroll'))
  await page.keyboard.press('j')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
})

test('a built-in pack installs as a group and its shortcuts fire', async ({ context, extensionId, server }) => {
  const options = await openOptions(context, extensionId)
  await options.locator('.tab-btn', { hasText: 'Packs' }).click()
  const card = options.locator('.pack-card').filter({ has: options.locator('.pack-name').getByText('Vim Navigation', { exact: true }) })
  await card.locator('.btn-primary', { hasText: 'Add' }).click()
  const modal = options.locator('.modal-panel')
  await expect(modal.locator('.modal-title')).toHaveText('Vim Navigation')
  await modal.locator('.modal-footer .btn-primary').click()
  await expect(modal).toHaveCount(0)
  await expect(options.locator('.toast')).toContainText('Added "Vim Navigation"')

  await options.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
  const group = options.locator('.shortcut-group').filter({ has: options.locator('.group-name').getByText('Vim Navigation', { exact: true }) })
  await expect(group).toHaveCount(1)
  await expect.poll(() => group.locator('.shortcut-label-title').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value)))
    .toContain('Scroll down')

  const page = await openPage(context, server.url('/scroll'))
  await page.keyboard.press('j')
  await expect.poll(async () => (await scroll(page)).y).toBeGreaterThan(0)
  await flush(page)
})

test('the edit-URL bar navigates to http(s) URLs, flags other text and keeps typed keys from the page', async ({ context, server }) => {
  await seedChrome(context, [
    CONTROL,
    { id: 'editurl', key: 'alt+e', action: 'editurl' },
    // Active in inputs, so only the edit-URL bar's own guard keeps typed keys from firing it.
    { id: 'down', key: 'j', action: 'scrolldown', activeInInputs: true },
  ])
  const page = await openPage(context, server.url('/scroll'))
  const bar = page.locator('#__shortkeys-editurl')
  const input = bar.locator('input')

  await page.keyboard.press('Alt+KeyE')
  await expect(input).toHaveValue(server.url('/scroll'))
  await expect(input).toBeFocused()

  await page.keyboard.type('jjj')
  await expect(input).toHaveValue('jjj')

  const error = bar.locator('[role="alert"]')
  await expect(error).toBeHidden()

  await input.fill('javascript://%0Adocument.title=1')
  await input.press('Enter')
  await expect(bar).toBeAttached()
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(page.url()).toBe(server.url('/scroll'))

  await input.fill('hello world')
  await expect(input).not.toHaveAttribute('aria-invalid')
  await expect(error).toBeHidden()
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(error).toHaveText('Enter an http or https URL')
  await expect(error).toBeVisible()
  expect(page.url()).toBe(server.url('/scroll'))

  await input.press('Backspace')
  await expect(input).not.toHaveAttribute('aria-invalid')
  await expect(error).toBeHidden()

  await input.press('Escape')
  await expect(bar).not.toBeAttached()
  await flush(page)
  expect((await scroll(page)).y).toBe(0)
  expect(page.url()).toBe(server.url('/scroll'))

  await page.keyboard.press('Alt+KeyE')
  await input.fill(server.url('/b'))
  await input.press('Enter')
  await expect(page).toHaveURL(server.url('/b'))
})
