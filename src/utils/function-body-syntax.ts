import { parser } from '@lezer/javascript'

const PREFIX = 'function f(){'
const SUFFIX = '\n}'

// Classic scripts treat `<!--` and a line-leading `-->` as line comments, but Lezer parses them as
// operators, so a body could hide its closing brace from the check. Reject `<!--` anywhere and
// `-->` when only whitespace or a block comment precedes it on its line.
const HTML_COMMENT = /<!--|(?:^|[\n\r\u2028\u2029]|\*\/)[\s\uFEFF]*-->/

/**
 * Whether `code` parses as exactly one standalone function body. Rejects syntax errors and bodies
 * that close the wrapping function early to run code outside it (for example `},x:alert(1),y:function(){`).
 * Uses Lezer rather than `new Function`, which MV3 service workers block, so early errors such as
 * duplicate `let` declarations aren't caught; each handler is registered as its own script for that.
 */
export function isValidFunctionBody(code: string): boolean {
  if (HTML_COMMENT.test(code)) return false
  const source = PREFIX + code + SUFFIX
  const tree = parser.parse(source)
  let hasError = false
  tree.iterate({
    enter(node) {
      if (node.type.isError) hasError = true
      return !hasError
    },
  })
  if (hasError) return false
  const statement = tree.topNode.firstChild
  return (
    statement?.name === 'FunctionDeclaration' &&
    statement.from === 0 &&
    statement.to === source.length &&
    statement.nextSibling === null
  )
}
