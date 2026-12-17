/** Return the decoded code of the newest bookmark titled `title` when it is a `javascript:` bookmarklet, otherwise ''. */
export async function getBookmarkletCode(title: string | undefined): Promise<string> {
  if (!title) return ''
  const nodes = await browser.bookmarks.search({ title })
  const url = nodes.reverse().find(node => node.url && node.title === title)?.url
  if (!url) return ''
  if (new URL(url).protocol !== 'javascript:') return ''
  const code = url.slice(url.indexOf(':') + 1)
  // Bare % signs make decodeURIComponent throw (#628); fall back to the raw body.
  try {
    return decodeURIComponent(code)
  } catch {
    return code
  }
}

