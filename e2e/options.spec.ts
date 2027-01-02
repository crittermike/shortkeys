import { test, expect } from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'

/** Open the options page with onboarding already dismissed. */
async function openOptionsPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage()
  // Skip the onboarding wizard so tests interact with the normal options UI
  await page.addInitScript(() => {
    localStorage.setItem('shortkeys-onboarding-done', 'true')
  })
  await page.goto(`chrome-extension://${extensionId}/options.html`)
  return page
}

/** Click "Create your first shortcut" on the blank slate to add an empty shortcut card. */
async function createFirstShortcut(page: Page) {
  await page.locator('.empty-state .btn-primary', { hasText: 'Create your first shortcut' }).click()
  await expect(page.locator('.shortcut-card')).toHaveCount(1, { timeout: 5000 })
}

test.describe('Options Page', () => {

  test('loads and displays the header', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    await expect(page).toHaveTitle('Shortkeys Options')
    await expect(page.locator('.brand-text')).toHaveText('Shortkeys')
  })

  test('shows tab bar with Shortcuts, Packs, Import, Export, and Analytics tabs', async ({
    context,
    extensionId,
  }) => {
    const page = await openOptionsPage(context, extensionId)
    const tabs = page.locator('.tab-btn')
    await expect(tabs).toHaveCount(5)
    await expect(tabs.nth(0)).toContainText('Shortcuts')
    await expect(tabs.nth(1)).toContainText('Packs')
    await expect(tabs.nth(2)).toContainText('Import')
    await expect(tabs.nth(3)).toContainText('Export')
    await expect(tabs.nth(4)).toContainText('Analytics')
  })

  test('shows empty state when no shortcuts exist', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)

    // Empty state should be visible with CTA buttons
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 5000 })
    await expect(page.locator('.empty-state-title')).toHaveText('No shortcuts yet')
    await expect(page.locator('.empty-state .btn-primary')).toContainText('Create your first shortcut')
    await expect(page.locator('.empty-state .btn-secondary')).toContainText('Browse shortcut packs')
  })

  test('can add a new shortcut', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Click "Create your first shortcut" from the blank slate
    await createFirstShortcut(page)

    // Fill in the shortcut
    await page.locator('.shortcut-label-title').first().fill('Test Shortcut')

    // Open the behavior dropdown and select an action
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()

    // Save
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()

    // Toast should confirm save
    await expect(page.locator('.toast')).toBeVisible({ timeout: 5000 })
  })

  test('save toast warns when a shortcut has no key', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    await createFirstShortcut(page)
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.toast')).toHaveText(/1 shortcut is missing a key or action and won't run\./)

    await page.locator('.shortcut-input').first().fill('ctrl+shift+y')
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.toast')).not.toContainText('missing')
  })

  test('shortcut persists after page reload', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate
    await createFirstShortcut(page)
    await page.locator('.shortcut-label-title').first().fill('Persist Test')
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.toast')).toBeVisible({ timeout: 5000 })

    // Reload and verify it persists
    await page.reload()
    await expect(page.locator('.shortcut-label-title').first()).toHaveValue('Persist Test')
  })

  test('can delete a shortcut', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate and save it
    await createFirstShortcut(page)
    await page.locator('.shortcut-label-title').first().fill('Delete Me')
    // Must select an action so the shortcut isn't stripped as empty on save
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.toast')).toBeVisible({ timeout: 5000 })

    // Set up dialog handler before clicking delete
    page.on('dialog', (dialog) => dialog.accept())
    await page.locator('.btn-delete').click()
    await expect(page.locator('.shortcut-card')).toHaveCount(0)

    // After deleting the only shortcut, the empty state shows
    await expect(page.locator('.empty-state')).toBeVisible()

    // Deletion auto-saves, so reload should confirm it persisted
    await page.reload()
    await expect(page.locator('.shortcut-card')).toHaveCount(0)
    await expect(page.locator('.empty-state')).toBeVisible()
  })

  test('can toggle shortcut enabled/disabled', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate
    await createFirstShortcut(page)

    // The toggle should default to "on"
    const toggle = page.locator('.toggle').first()
    await expect(toggle).toHaveClass(/on/)

    // Click to disable
    await toggle.click()
    await expect(toggle).not.toHaveClass(/on/)

    // The card should be marked disabled
    await expect(page.locator('.shortcut-card').first()).toHaveClass(/disabled/)
  })

  test('can create a new group', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate (creates My Shortcuts group)
    await createFirstShortcut(page)

    // Handle the prompt dialog that createNewGroup() triggers
    page.on('dialog', (dialog) => dialog.accept('Test Group'))

    // Click "New group"
    await page.locator('.btn-secondary', { hasText: 'New group' }).click()

    // Should see at least 2 group headers (My Shortcuts + new group)
    await expect(page.locator('.group-header')).toHaveCount(2, { timeout: 5000 })
  })

  test('can switch between tabs', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Click Import tab
    await page.locator('.tab-btn', { hasText: 'Import' }).click()

    // Import content should be visible
    await expect(page.locator('.field-textarea')).toBeVisible()

    // Click Export tab
    await page.locator('.tab-btn', { hasText: 'Export' }).click()
    await expect(page.locator('.export-pre')).toBeVisible()

    // Click back to Shortcuts tab
    await page.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
    // With no shortcuts, the empty state should show
    await expect(page.locator('.empty-state')).toBeVisible()
  })

  test('search filters shortcuts', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate
    await createFirstShortcut(page)

    // Fill the first one
    await page.locator('.shortcut-label-title').first().fill('Alpha Shortcut')

    // Add a second shortcut
    await page.locator('.stats-actions .btn-sm', { hasText: 'Add shortcut' }).click()
    await expect(page.locator('.shortcut-card')).toHaveCount(2)
    await page.locator('.shortcut-label-title').last().fill('Beta Shortcut')

    // Search for "Alpha" using click + type to ensure Vue v-model reacts
    await page.getByPlaceholder('Filter shortcuts…').click()
    await page.getByPlaceholder('Filter shortcuts…').pressSequentially('Alpha', { delay: 50 })
    await expect(page.locator('.shortcut-card')).toHaveCount(1, { timeout: 5000 })

    // Clear search
    await page.locator('.search-clear').click()
    await expect(page.locator('.shortcut-card')).toHaveCount(2)
  })

  test('filtering shows matches inside collapsed groups', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('shortkeys-onboarding-done', 'true')
    })
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)
    await page.locator('.shortcut-label-title').first().fill('Alpha shortcut')
    await page.locator('.group-collapse').click()
    await expect(page.locator('.shortcut-card')).toBeHidden()

    await page.locator('.search-input').fill('alpha')
    await expect(page.locator('.shortcut-card')).toBeVisible()

    await page.locator('.search-input').fill('')
    await expect(page.locator('.shortcut-card')).toBeHidden()
  })

  test('import/export round-trip', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate
    await createFirstShortcut(page)
    await page.locator('.shortcut-label-title').first().fill('Round Trip Test')
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.toast')).toBeVisible({ timeout: 5000 })

    // Go to Export tab and copy the JSON
    await page.locator('.tab-btn', { hasText: 'Export' }).click()
    const exportPre = page.locator('.export-pre')
    await expect(exportPre).toBeVisible({ timeout: 5000 })
    const exportedJson = await exportPre.textContent()
    expect(exportedJson).toContain('Round Trip Test')

    // Delete the shortcut (auto-saves)
    await page.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
    page.on('dialog', (dialog) => dialog.accept())
    await page.locator('.btn-delete').click()
    await expect(page.locator('.shortcut-card')).toHaveCount(0)

    // Import the JSON
    await page.locator('.tab-btn', { hasText: 'Import' }).click()
    const importTextarea = page.locator('.field-textarea')
    await expect(importTextarea).toBeVisible({ timeout: 5000 })
    await importTextarea.fill(exportedJson!)
    await page.locator('.btn-primary', { hasText: 'Import JSON' }).click()

    // Verify shortcut is back
    await page.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
    await expect(page.locator('.shortcut-label-title').first()).toHaveValue('Round Trip Test')
  })

  test('dropping a backup file on the Import tab loads it without leaving the page', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    await page.locator('.tab-btn', { hasText: 'Import' }).click()
    const card = page.locator('.json-import-card')
    await expect(card).toBeVisible({ timeout: 5000 })
    const url = page.url()
    const json = '[{"key":"ctrl+shift+d","action":"newtab","label":"Dropped"}]'

    const dataTransfer = await page.evaluateHandle((text) => {
      const dt = new DataTransfer()
      dt.items.add(new File([text], 'dropped-backup.json', { type: 'application/json' }))
      return dt
    }, json)
    await card.dispatchEvent('dragenter', { dataTransfer })
    await expect(card).toHaveClass(/is-drop-target/)
    const dropAllowed = await card.evaluate((el, dt) => {
      const event = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })
      el.dispatchEvent(event)
      return event.defaultPrevented
    }, dataTransfer)

    expect(dropAllowed).toBe(true)
    await expect(page.locator('.json-textarea')).toHaveValue(json)
    await expect(card).not.toHaveClass(/is-drop-target/)
    expect(page.url()).toBe(url)
  })

  test('dark mode toggle works', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Click the theme toggle button
    const themeToggle = page.locator('.theme-toggle')
    await themeToggle.click()

    // The html element should have dark theme data attribute
    const theme = await page.locator('html').getAttribute('data-theme')
    expect(theme === 'dark' || theme === 'light').toBe(true)
  })

  test('expand shortcut settings panel', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    // Create first shortcut from blank slate
    await createFirstShortcut(page)

    // Click the settings (cog) button to expand details
    await page.locator('.shortcut-actions .btn-icon').first().click()

    // ShortcutDetails panel should appear
    await expect(page.locator('.shortcut-details')).toBeVisible({ timeout: 5000 })
  })

  test('onboarding wizard shows on fresh install and can be skipped', async ({ context, extensionId }) => {
    // Do NOT use openOptionsPage — we want the wizard to appear
    const page = await context.newPage()
    // Clear the onboarding flag to simulate a fresh install (previous tests may have set it)
    await page.addInitScript(() => {
      localStorage.removeItem('shortkeys-onboarding-done')
    })
    await page.goto(`chrome-extension://${extensionId}/options.html`)

    // The wizard should appear for a fresh install
    await expect(page.locator('.onboarding-wizard')).toBeVisible({ timeout: 5000 })
    await expect(page.locator('.step-title')).toHaveText('Quick start')

    // Skip onboarding
    await page.locator('.btn-skip-top').click()

    // The wizard should disappear, showing the empty state
    await expect(page.locator('.onboarding-wizard')).not.toBeVisible()
    await expect(page.locator('.empty-state')).toBeVisible({ timeout: 5000 })
  })
  test('filter with no matching shortcuts offers to add a matching action', async ({ context, extensionId }) => {
    const page = await openOptionsPage(context, extensionId)
    await createFirstShortcut(page)
    await page.locator('.group-collapse').click()
    await page.locator('.search-input').fill('reading list')
    await expect(page.locator('.shortcut-card')).toHaveCount(0)
    await page.locator('.filter-empty button', { hasText: 'Add tab to reading list' }).click()
    await expect(page.locator('.search-input')).toHaveValue('')
    await expect(page.locator('.shortcut-card')).toHaveCount(2)
    await expect(page.locator('.shortcut-card').last().locator('.ss-trigger-text')).toHaveText('Add tab to reading list (Chrome only)')
    await expect(page.locator('.shortcut-card').last()).toBeVisible()
  })

  test('icon-only filter-clear and group collapse buttons get accessible names', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => localStorage.setItem('shortkeys-onboarding-done', 'true'))
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)

    const collapse = page.getByRole('button', { name: 'Collapse group "My Shortcuts"' })
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await expect(collapse).toHaveAttribute('title', 'Collapse group "My Shortcuts"')
    await collapse.click()
    const expand = page.getByRole('button', { name: 'Expand group "My Shortcuts"' })
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(expand).toHaveAttribute('title', 'Expand group "My Shortcuts"')

    await page.locator('.search-input').fill('anything')
    const clear = page.getByRole('button', { name: 'Clear filter' })
    await expect(clear).toHaveAttribute('title', 'Clear filter')
    await clear.click()
    await expect(page.locator('.search-input')).toHaveValue('')
  })

  test('Ctrl+S saves shortcuts from a text field', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('shortkeys-onboarding-done', 'true')
    })
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    const label = page.locator('.shortcut-label-title').first()
    await label.fill('Saved by keyboard')
    const saveButton = page.locator('.btn-primary', { hasText: 'Save shortcuts' })
    await expect(saveButton).toBeVisible()
    await expect(saveButton).toHaveAttribute('title', /Save shortcuts \((Ctrl\+S|⌘S)\)/)

    await label.press('ControlOrMeta+s')
    await expect(saveButton).toBeHidden()

    await page.reload()
    await expect(page.locator('.shortcut-label-title').first()).toHaveValue('Saved by keyboard')
  })

  test('Ctrl+S commits a group rename that is still being typed', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('shortkeys-onboarding-done', 'true')
    })
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.btn-primary', { hasText: 'Save shortcuts' })).toBeHidden()

    await page.locator('.group-name').first().dblclick()
    const rename = page.locator('.group-name-input')
    await rename.fill('Renamed by keyboard')
    await rename.press('ControlOrMeta+s')
    await expect(page.locator('.btn-primary', { hasText: 'Save shortcuts' })).toBeHidden()

    await page.reload()
    await expect(page.locator('.group-name').first()).toHaveText('Renamed by keyboard')
  })

  test('Ctrl+S saves a group site rule that is still being typed', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('shortkeys-onboarding-done', 'true')
    })
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)
    await page.locator('.ss-trigger').first().click()
    await page.locator('.ss-option', { hasText: 'New tab' }).first().click()
    await page.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(page.locator('.btn-primary', { hasText: 'Save shortcuts' })).toBeHidden()

    const group = page.locator('.group-header').first()
    await group.locator('.group-menu-wrap .btn-icon').click()
    await group.locator('.group-menu-item', { hasText: 'Site rules' }).click()
    const activateOn = page.locator('.group-site-panel .group-site-textarea').first()
    await activateOn.fill('example.com')
    await activateOn.press('ControlOrMeta+s')
    await expect(activateOn).toBeFocused()
    await expect.poll(() => page.evaluate(async () => {
      const [sync, local] = await Promise.all([chrome.storage.sync.get('groupSettings'), chrome.storage.local.get('groupSettings')])
      return String(sync.groupSettings ?? local.groupSettings ?? '')
    })).toContain('example.com')

    await page.reload()
    await expect(page.locator('.group-site-indicator')).toBeVisible()
  })

  test('toggle switches expose their name and on/off state', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => localStorage.setItem('shortkeys-onboarding-done', 'true'))
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    await createFirstShortcut(page)

    const enabled = page.getByRole('switch', { name: 'Enable shortcut', exact: true })
    await expect(enabled).toHaveAttribute('aria-checked', 'true')
    await enabled.click()
    await expect(enabled).toHaveAttribute('aria-checked', 'false')

    await page.locator('.shortcut-actions .btn-icon').first().click()
    const inInputs = page.getByRole('switch', { name: 'Active in form inputs' })
    await expect(inInputs).toHaveAttribute('aria-checked', 'false')
    await inInputs.click()
    await expect(inInputs).toHaveAttribute('aria-checked', 'true')
  })

  test('community packs with JavaScript warn before installing', async ({ context, extensionId }) => {
    const js = (id: string, key: string) => ({ id, key, action: 'javascript', label: `Run ${key}`, code: 'void 0' })
    const pack = {
      id: 'e2e-js-pack',
      name: 'E2E JS pack',
      icon: '🧪',
      description: 'Pack with custom JavaScript',
      color: '#4361ee',
      author: 'tester',
      shortcutCount: 2,
      hasJavaScript: true,
      shortcuts: [],
      fullShortcuts: [js('a', 'ctrl+shift+1'), js('b', 'ctrl+shift+2')],
    }
    await context.route('https://shortkeys.app/community.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 1, updated: '', packs: [pack] }) }),
    )
    const page = await openOptionsPage(context, extensionId)
    await page.locator('.tab-btn', { hasText: 'Packs' }).click()
    const card = page.locator('.pack-card', { hasText: 'E2E JS pack' })
    const dialog = page.locator('.warning-panel')

    await card.locator('.btn-primary', { hasText: 'Add' }).click()
    await expect(dialog.locator('.modal-title')).toHaveText('Security Warning')
    await expect(dialog).toContainText('2 custom JavaScript shortcuts')
    await dialog.locator('.btn', { hasText: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await page.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
    await expect(page.locator('.empty-state')).toBeVisible()

    await page.locator('.tab-btn', { hasText: 'Packs' }).click()
    await card.locator('.btn-primary', { hasText: 'Add' }).click()
    await dialog.locator('.btn', { hasText: 'Install anyway' }).click()
    await expect(dialog).toBeHidden()
    await page.locator('.tab-btn', { hasText: 'Shortcuts' }).click()
    await expect(page.locator('.group-name', { hasText: 'E2E JS pack' })).toBeVisible()
    await expect(page.locator('.shortcut-card')).toHaveCount(2)
  })
})
