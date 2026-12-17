import { parser } from '@lezer/javascript'

const PREFIX = 'function f(){'
const SUFFIX = '\n}'

/**
 * Whether `code` parses as exactly one standalone function body. Rejects syntax errors and bodies
 * that close the wrapping function early to run code outside it (for example `},x:alert(1),y:function(){`).
 * Uses Lezer rather than `new Function`, which MV3 service workers block.
 */
export function isValidFunctionBody(code: string): boolean {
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
