import { loadKeys, loadGroupSettings } from '@/utils/storage'
import { isShortcutAvailable, type KeySetting } from '@/utils/url-matching'

/** Shortcuts that apply on the given URL. Empty storage (e.g. a fresh install) yields []. */
export async function getKeysForUrl(url: string): Promise<KeySetting[]> {
  const raw = await loadKeys()
  if (!raw) return []
  const keys: KeySetting[] = JSON.parse(raw)
  const groupSettings = await loadGroupSettings()
  return keys.filter((key) => isShortcutAvailable(key, url, groupSettings))
}
