import { describe, it, expect } from 'vitest'
import config from '../wxt.config'

function optionalPermissions(browser: string): string[] {
  const manifest = (config.manifest as (env: { browser: string }) => { optional_permissions: string[] })({ browser })
  return manifest.optional_permissions
}

describe('manifest optional_permissions', () => {
  // Tab group actions call permissions.request({ permissions: ['tabGroups'] }), which Firefox rejects unless declared
  it.each(['chrome', 'firefox'])('declares tabGroups on %s', (browser) => {
    expect(optionalPermissions(browser)).toContain('tabGroups')
  })
})
