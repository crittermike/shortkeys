import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ACTION_CATEGORIES } from '../src/utils/actions-registry'
import { JS_SNIPPETS } from '../src/utils/js-snippets'

const root = resolve(__dirname, '..')
const indexAstro = readFileSync(resolve(root, 'site/src/pages/index.astro'), 'utf8')
const readme = readFileSync(resolve(root, 'README.md'), 'utf8')

function parseHomepageCategories() {
  const blocks = indexAstro.split('<div class="action-category"').slice(1)
  return blocks.map((block) => {
    const name = block.match(/data-category="([^"]+)"/)?.[1] ?? ''
    const count = Number(block.match(/<span class="action-count">(\d+) actions?<\/span>/)?.[1])
    const items = [...block.matchAll(/<div class="action-item">/g)].length
    return { name, count, items }
  })
}

describe('homepage action list', () => {
  const categories = parseHomepageCategories()

  it('has categories', () => {
    expect(categories.length).toBeGreaterThan(0)
  })

  it.each(categories)('$name header count matches its listed items', ({ count, items }) => {
    expect(count).toBe(items)
  })

  it('lists every non-snippet registry action', () => {
    const registryCount = Object.entries(ACTION_CATEGORIES)
      .filter(([name]) => name !== 'Page Scripts')
      .reduce((sum, [, actions]) => sum + actions.length, 0)
    const listed = categories
      .filter((c) => c.name !== 'Page Scripts')
      .reduce((sum, c) => sum + c.items, 0)
    expect(listed).toBe(registryCount)
  })

  it('lists every page script snippet', () => {
    expect(categories.find((c) => c.name === 'Page Scripts')?.items).toBe(JS_SNIPPETS.length)
  })
})

describe('README', () => {
  it('states the registry category count', () => {
    const count = Number(readme.match(/across (\d+) categories/)?.[1])
    expect(count).toBe(Object.keys(ACTION_CATEGORIES).length)
  })
})
