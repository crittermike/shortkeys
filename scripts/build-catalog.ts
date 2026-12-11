/**
 * Script to generate catalog.json from built-in packs and community.json from community packs.
 * Run: npx tsx scripts/build-catalog.ts
 */
import { ALL_PACKS } from '../src/packs/index.js'
import type { ShortcutPack } from '../src/packs/index.js'
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

export const DEFAULT_COMMUNITY_DIR = resolve(__dirname, '../packs/community')
const OUT_DIR = resolve(__dirname, '../site/public')

export interface CommunityPackJson {
  name: string
  icon: string
  description: string
  author: string
  shortcuts: Array<{
    key: string
    action: string
    label?: string
    code?: string
    [key: string]: unknown
  }>
}

// Deterministic color palette for community packs
export const COLOR_PALETTE = [
  '#4361ee', '#7c3aed', '#0891b2', '#059669', '#d97706',
  '#dc2626', '#db2777', '#6366f1', '#0284c7', '#16a34a',
]

export function hashString(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

function summarizeShortcuts(shortcuts: Array<{ key: string; action: string; label?: string }>) {
  return shortcuts.map((s) => ({
    key: s.key,
    action: s.action,
    label: s.label || s.action,
  }))
}

// --- Built-in packs catalog ---
export function buildCatalog(packs: ShortcutPack[] = ALL_PACKS) {
  return {
    version: 1,
    updated: new Date().toISOString(),
    packs: packs.map((pack) => ({
      id: pack.id,
      name: pack.name,
      icon: pack.icon,
      description: pack.description,
      color: pack.color,
      shortcutCount: pack.shortcuts.length,
      shortcuts: summarizeShortcuts(pack.shortcuts),
      fullShortcuts: pack.shortcuts,
    })),
  }
}

// --- Community packs catalog ---
export function buildCommunityCatalog(communityDir: string = DEFAULT_COMMUNITY_DIR) {
  const communityFiles = readdirSync(communityDir).filter((f) => f.endsWith('.json'))
  const packs = communityFiles.map((file) => {
    const raw = readFileSync(resolve(communityDir, file), 'utf-8')
    const pack: CommunityPackJson = JSON.parse(raw)
    return {
      id: `community-${file.replace(/\.json$/, '')}`,
      name: pack.name,
      icon: pack.icon,
      description: pack.description,
      color: COLOR_PALETTE[hashString(pack.name) % COLOR_PALETTE.length],
      author: pack.author,
      shortcutCount: pack.shortcuts.length,
      hasJavaScript: pack.shortcuts.some((s) => s.action === 'javascript'),
      shortcuts: summarizeShortcuts(pack.shortcuts),
      fullShortcuts: pack.shortcuts,
    }
  })
  return {
    version: 1,
    updated: new Date().toISOString(),
    packs,
  }
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true })

  const catalog = buildCatalog()
  writeFileSync(resolve(OUT_DIR, 'catalog.json'), JSON.stringify(catalog, null, 2))
  console.log(`Generated catalog.json with ${catalog.packs.length} packs`)

  const communityCatalog = buildCommunityCatalog()
  writeFileSync(resolve(OUT_DIR, 'community.json'), JSON.stringify(communityCatalog, null, 2))
  console.log(`Generated community.json with ${communityCatalog.packs.length} community packs`)
}

// Only write files when run directly (e.g. `npx tsx scripts/build-catalog.ts`), not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main()
}
