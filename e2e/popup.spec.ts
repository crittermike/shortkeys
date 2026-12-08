import { test, expect } from './fixtures'
import type { BrowserContext, Page } from '@playwright/test'

/** Open the options page with onboarding already dismissed. */
async function openOptionsPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage()
  await page.addInitScript(() => {
    localStorage.setItem('shortkeys-onboarding-done', 'true')
  })
  await page.goto(`chrome-extension://${extensionId}/options.html`)
  return page
}

test.describe('Popup Command Palette', () => {

  test('popup page loads with search input', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.goto(`chrome-extension://${extensionId}/popup.html`)

    // The popup should show the search input
    await expect(page.locator('.search-bar input')).toBeVisible({ timeout: 5000 })
  })

  test('popup exposes built-in actions without configured shortcuts', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.goto(`chrome-extension://${extensionId}/popup.html`)

    await expect(page.locator('.result-row').first()).toBeVisible()
    await page.locator('.search-bar input').fill('Close other tabs')
    await expect(page.locator('.result-row')).toHaveCount(1)
    await expect(page.locator('.result-label')).toHaveText('Close other tabs')
  })

  test('no-match state offers no create button while popup-empty-create is off', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.goto(`chrome-extension://${extensionId}/popup.html`)

    await page.locator('.search-bar input').fill('zzz no such action zzz')
    await expect(page.locator('.empty')).toContainText('No matching shortcuts or actions')
    await expect(page.locator('.empty-create')).toHaveCount(0)
  })

  test('no-match state opens quick-add when popup-empty-create is on', async ({ context, extensionId }) => {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('shortkeys-flag-popup-empty-create', 'on')
    })
    await page.goto(`chrome-extension://${extensionId}/popup.html`)

    await page.locator('.search-bar input').fill('zzz no such action zzz')
    await page.locator('.empty-create', { hasText: 'Create a shortcut' }).click()
    await expect(page.locator('.quick-add')).toBeVisible()
    await expect(page.locator('.empty')).toHaveCount(0)
  })

  test('popup arrow keys wrap only with the popup-wrap-navigation flag', async ({ context, extensionId }) => {
    for (const flag of ['off', 'on']) {
      const page = await context.newPage()
      await page.addInitScript((value) => localStorage.setItem('shortkeys-flag-popup-wrap-navigation', value), flag)
      await page.goto(`chrome-extension://${extensionId}/popup.html`)
      const input = page.locator('.search-bar input')
      const rows = page.locator('.result-row')
      // The input is focused once saved shortcuts finish loading.
      await expect(input).toBeFocused()
      const last = (await rows.count()) - 1

      await input.press('ArrowUp')
      await expect(rows.nth(flag === 'on' ? last : 0)).toHaveClass(/selected/)
      if (flag === 'on') {
        await input.press('ArrowDown')
        await expect(rows.first()).toHaveClass(/selected/)
      }
      await page.close()
    }
  })

  test('Escape clears a non-empty search only with the popup-escape-clears flag', async ({ context, extensionId }) => {
    for (const flag of ['off', 'on']) {
      const page = await context.newPage()
      await page.addInitScript((value) => {
        localStorage.setItem('shortkeys-flag-popup-escape-clears', value)
        // Chrome dismisses the action popup only on an Escape the page leaves unconsumed. Headless Chrome
        // never dismisses it, so record whether each Escape was consumed instead.
        const escapes: boolean[] = []
        ;(window as any).__escapesConsumed = escapes
        window.addEventListener('keydown', (e) => { if (e.key === 'Escape') escapes.push(e.defaultPrevented) })
      }, flag)
      await page.goto(`chrome-extension://${extensionId}/popup.html`)
      const input = page.locator('.search-bar input')
      await expect(input).toBeFocused()
      const consumed = () => page.evaluate(() => (window as any).__escapesConsumed)

      await input.fill('Close other tabs')
      await expect(page.locator('.result-row')).toHaveCount(1)
      await input.press('Escape')
      if (flag === 'on') {
        await expect(input).toHaveValue('')
        await expect(page.locator('.result-row').nth(1)).toBeVisible()
        await input.press('Escape')
        expect(await consumed()).toEqual([true, false])
      } else {
        await expect(input).toHaveValue('Close other tabs')
        expect(await consumed()).toEqual([false])
      }
      await page.close()
    }
  })

  test('popup exposes listbox semantics only with the popup-aria-results flag', async ({ context, extensionId }) => {
    for (const flag of ['off', 'on']) {
      const page = await context.newPage()
      await page.addInitScript((value) => localStorage.setItem('shortkeys-flag-popup-aria-results', value), flag)
      await page.goto(`chrome-extension://${extensionId}/popup.html`)
      const input = page.locator('.search-bar input')
      await expect(input).toBeFocused()

      if (flag === 'off') {
        await expect(input).not.toHaveAttribute('role')
        await expect(page.locator('.results')).not.toHaveAttribute('role')
        await page.close()
        continue
      }

      await expect(page.getByRole('combobox', { name: 'Search shortcuts and actions' })).toBeFocused()
      await expect(input).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('listbox', { name: 'Shortcuts and actions' })).toBeVisible()
      await expect(input).toHaveAttribute('aria-activedescendant', 'palette-option-0')
      await expect(page.locator('#palette-option-0')).toHaveAttribute('aria-selected', 'true')

      await input.press('ArrowDown')
      await expect(input).toHaveAttribute('aria-activedescendant', 'palette-option-1')
      await expect(page.locator('#palette-option-1')).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('#palette-option-0')).toHaveAttribute('aria-selected', 'false')

      await input.fill('zzz no such action zzz')
      await expect(input).toHaveAttribute('aria-expanded', 'false')
      await expect(input).not.toHaveAttribute('aria-activedescendant')
      await page.close()
    }
  })

  test('popup lists saved shortcuts', async ({ context, extensionId }) => {
    // First configure a shortcut via the options page
    const optionsPage = await openOptionsPage(context, extensionId)

    // Create first shortcut from blank slate
    await optionsPage.locator('.empty-state .btn-primary', { hasText: 'Create your first shortcut' }).click()
    await expect(optionsPage.locator('.shortcut-card')).toHaveCount(1, { timeout: 5000 })

    // Fill in the shortcut
    await optionsPage.locator('.shortcut-label-title').first().fill('Popup Test Action')

    // Set a key via input field
    await optionsPage.locator('.shortcut-input').first().fill('p')

    // Select action
    await optionsPage.locator('.ss-trigger').first().click()
    await optionsPage.locator('.ss-option', { hasText: 'New tab' }).first().click()

    // Save and wait for storage to persist
    await optionsPage.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(optionsPage.locator('.toast')).toBeVisible({ timeout: 5000 })
    await optionsPage.waitForTimeout(500)

    // Now open the popup
    const popupPage = await context.newPage()
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`)

    // The shortcut should appear in the popup list
    await expect(popupPage.locator('.result-row').first()).toBeVisible({ timeout: 10000 })
    await expect(popupPage.locator('.result-label').first()).toContainText('Popup Test Action')
  })

  test('popup search filters shortcuts', async ({ context, extensionId }) => {
    // Configure two shortcuts via options page
    const optionsPage = await openOptionsPage(context, extensionId)

    // Create first shortcut from blank slate
    await optionsPage.locator('.empty-state .btn-primary', { hasText: 'Create your first shortcut' }).click()
    await expect(optionsPage.locator('.shortcut-card')).toHaveCount(1, { timeout: 5000 })

    // Fill the first shortcut
    await optionsPage.locator('.shortcut-label-title').first().fill('Navigate Home')
    await optionsPage.locator('.shortcut-input').first().fill('h')
    await optionsPage.locator('.ss-trigger').first().click()
    await optionsPage.locator('.ss-option', { hasText: 'New tab' }).first().click()

    // Add a second shortcut
    await optionsPage.locator('.stats-actions .btn-sm', { hasText: 'Add shortcut' }).click()
    await optionsPage.locator('.shortcut-label-title').last().fill('Close Window')
    await optionsPage.locator('.shortcut-input').last().fill('w')
    await optionsPage.locator('.ss-trigger').last().click()
    await optionsPage.locator('.ss-option', { hasText: 'Close window' }).first().click()

    // Save
    await optionsPage.locator('.btn-primary', { hasText: 'Save shortcuts' }).click()
    await expect(optionsPage.locator('.toast')).toBeVisible({ timeout: 5000 })

    // Open popup and search
    const popupPage = await context.newPage()
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`)

    // Should see both
    await expect(popupPage.locator('.result-row').first()).toBeVisible({ timeout: 5000 })

    // Search a custom label (built-in descriptions also contain "Navigate").
    await popupPage.locator('.search-bar input').fill('Navigate Home')
    await expect(popupPage.locator('.result-row')).toHaveCount(1)
    await expect(popupPage.locator('.result-label').first()).toContainText('Navigate Home')
  })
})
