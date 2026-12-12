<p align="center">
  <img src="public/images/icon_128.png" alt="Shortkeys logo" width="96" height="96" />
</p>

<h1 align="center">Shortkeys</h1>

<p align="center">
  <strong>Custom keyboard shortcuts for your browser</strong><br>
  A browser extension for Chrome, Edge, Opera, and Firefox with 200,000+ Chrome users.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck">Chrome Web Store</a> · <a href="https://addons.mozilla.org/firefox/addon/shortkeys/">Firefox Add-ons</a> · <a href="https://shortkeys.app">Website</a> · <a href="https://github.com/crittermike/shortkeys/issues">Issues</a>
</p>

<br>

<p align="center">
  <img src="site/public/images/screenshot-hero.png" alt="Shortkeys options page" width="700" />
</p>

## Features

- ⚡ **125+ built-in actions** across 12 categories: scrolling, tabs, navigation, video controls, search, bookmarks, windows, zooming, page tools, link hints, page scripts, and more
- 🔍 **Command palette** - search saved shortcuts and run unassigned, zero-config actions without creating shortcuts. Quick-add opens settings when an action needs parameters.
- 📦 **9 curated shortcut packs** - one-click install for Vim, Emacs, YouTube, Productivity, Developer, Reading, Tab Manager, Keyboard Power, and Media Control
- ☁️ **Cloud sync** with automatic local fallback when data exceeds sync quota
- 📁 **Groups** - organize shortcuts into collapsible, renamable sections with bulk enable/disable
- 🔗 **Macro chaining** - chain multiple actions into a single shortcut, with separate URLs, text, and other settings for each step
- 🌐 **Site filtering** - all sites, blocklist, or allowlist per shortcut
- 🎬 **Live reload** - shortcuts update in all tabs instantly, no page refresh needed
- 🔗 **Shareable links** - generate a URL to share shortcuts or groups with anyone
- ⌨️ **Shortcut recorder** with multi-key sequence support (e.g. `g i`, `g h`)
- ⚠️ **Conflict detection** - platform-aware warnings for browser default clashes
- 🌙 **Dark mode** following system preference
- 📜 **Userscript import** from Greasyfork and OpenUserJS
- 🧙 **Guided onboarding** wizard for new users
- ↩️ **Undo/redo** in the settings page

<details>
<summary><strong>More screenshots</strong></summary>

### Custom JavaScript editor

<img src="site/public/images/screenshot-custom-js.png" alt="Custom JavaScript editor" width="700" />

### Macro chaining

<img src="site/public/images/screenshot-macros.png" alt="Macro chaining" width="700" />

### Dark mode

<img src="site/public/images/screenshot-dark-mode.png" alt="Dark mode" width="700" />

</details>

## Install

<table>
  <tr>
    <td align="center">
      <a href="https://chromewebstore.google.com/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck">
        <img src="public/images/browser-chrome.png" alt="Chrome" width="48" /><br>
        <strong>Chrome</strong>
      </a>
    </td>
    <td align="center">
      <a href="https://addons.mozilla.org/firefox/addon/shortkeys/">
        <img src="public/images/browser-firefox.png" alt="Firefox" width="48" /><br>
        <strong>Firefox</strong>
      </a>
    </td>
    <td align="center">
      <a href="https://chromewebstore.google.com/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck">
        <img src="public/images/browser-edge.png" alt="Edge" width="48" /><br>
        <strong>Edge</strong>
      </a>
    </td>
    <td align="center">
      <a href="https://addons.opera.com/extensions/details/shortkeys/">
        <img src="public/images/browser-opera.png" alt="Opera" width="48" /><br>
        <strong>Opera</strong>
      </a>
    </td>
  </tr>
</table>

Edge users can install Shortkeys from the Chrome Web Store; it isn't listed on Edge Add-ons.

Shortkeys 5.1.0 and later is available from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/shortkeys/) for desktop Firefox 153 or later.

### Firefox permissions

Firefox lists some permissions as optional. You only need the ones for the features you use:

- **Access your data for all websites** is required. Without it, shortcuts only work on sites you've allowed, and the Shortkeys settings page shows an **Allow site access** button.
- **Allow unverified third-party scripts to access your data** is only for custom JavaScript, including JavaScript steps in macros and `javascript:` bookmarklets. Every other shortcut works without it. It lets scripts you write or import yourself run on the current page when you press the shortcut, or on a tab you pick when you click **Test**. Those scripts can read and change that page, so only grant it if you use custom JavaScript and trust the code.
- **Optional data sharing** is only for QR codes, search actions, and publishing community packs, which send data to qrserver.com, the search provider, or GitHub.

To revoke a permission, open `about:addons`, choose Shortkeys, open **Permissions**, and turn it off. See the [Firefox permissions docs](https://shortkeys.app/docs#firefox-permissions) for details.

### Firefox technical notes

Firefox builds use Manifest V3. Custom JavaScript, JavaScript macros, and bookmarklets use Firefox's native user-script API: enable the optional permission, review and install each script, and reinstall after editing its code or website scope. Removing a script disables execution without deleting its editable code. Remote userscript URL loading is unavailable in Firefox. Optional data transmission requires Firefox's built-in consent and stops when that consent is revoked.

Firefox upgrades from v4.0.2 also read the legacy `localStorage.shortkeys` format when no newer shortcuts are saved. The original data is kept, and scripts still require explicit installation. If an earlier v5 upgrade already saved an empty list, existing v5 settings take precedence; recover the legacy JSON through the extension's developer tools rather than uninstalling the extension (which removes its data).

For an affected profile, open `about:debugging#/runtime/this-firefox`, find Shortkeys, click **Inspect**, and use the **Console** to run `copy(JSON.stringify(JSON.parse(localStorage.getItem('shortkeys')).keys, null, 2))`. Save the copied JSON as a backup, then paste it into Shortkeys' **Import** tab. If the command reports an error, stop rather than clearing any data. After importing, enable custom JavaScript and review and install each script in its shortcut settings.

### Build from source

To build from source for development:

```bash
npm install
npm run build          # Chrome → .output/chrome-mv3/
npm run build:firefox  # Firefox 153+ → .output/firefox-mv3/
```

## Development

```bash
npm run dev            # Chrome dev mode with hot reload
npm run dev:firefox    # Firefox dev mode
npm run typecheck      # TypeScript and Vue checks
npm test               # Run all tests (1,400+ tests)
npm run test:watch     # Watch mode
npm run test:coverage  # With coverage report
```

## Project structure

```
src/
├── entrypoints/
│   ├── background.ts        # Service worker: messaging, action dispatch, storage sync
│   ├── content.ts           # Content script: Mousetrap key bindings, cheat sheet, dark mode
│   ├── options/             # Options page (Vue 3 SPA)
│   └── popup/               # Command palette popup
├── actions/                 # Action handlers and helpers
├── components/              # Vue components (CodeEditor, SearchSelect, ShortcutRecorder)
├── composables/             # Vue composables (shortcuts, groups, macros, undo/redo, and more)
├── packs/                   # Pack registry (loads the curated packs from packs/official/)
└── utils/                   # Storage, URL matching, conflict detection, JS snippets

packs/                       # Curated (official/) and community shortcut packs as JSON
site/                        # shortkeys.app (Astro SSG, deployed to Netlify)
tests/                       # Vitest unit and integration tests (1,400+)
marketing/                   # Store listing copy, screenshot plans, promo assets
```

## Tech stack

- **WXT** - Vite-based browser extension framework
- **Vue 3** - Composition API with `<script setup>`
- **TypeScript** throughout
- **Vitest** - 1,400+ unit and integration tests
- **Mousetrap** - keyboard shortcut detection
- **CodeMirror 6** - JavaScript editor with syntax highlighting
- **Astro** - community website (shortkeys.app)

## Contributing

Pull requests are welcome. Please ensure all tests pass (`npm test`) before submitting. For bugs and feature requests, open a [GitHub issue](https://github.com/crittermike/shortkeys/issues).

Use Node 22, the version used in CI. Release preparation and browser signing requirements are documented in [RELEASING.md](RELEASING.md).

## Support

Shortkeys is free and open source. If you find it useful, consider supporting development:

- ⭐ [Star this repo](https://github.com/crittermike/shortkeys)
- 💛 [Sponsor on GitHub](https://github.com/sponsors/crittermike)
- ☕ [Buy me a coffee](https://buymeacoffee.com/crittermike)
- 📝 [Leave a review](https://chromewebstore.google.com/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck/reviews)

## Credits and license

Icon by [Freepik](https://www.flaticon.com/authors/freepik) from [Flaticon](https://www.flaticon.com/).

Licensed under the [MIT License](LICENSE.md).
