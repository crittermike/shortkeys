import { parser } from '@lezer/javascript'

type Tree = ReturnType<typeof parser.parse>

const PREFIX = 'function f(){'
const SUFFIX = '\n}'

// Nodes whose text is never code, so HTML-comment markers inside them are harmless.
const LITERAL_NODES = new Set(['String', 'TemplateString', 'RegExp', 'LineComment', 'BlockComment'])

const FUNCTION_NODES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration'])

type Node = ReturnType<Tree['resolveInner']>

/** The nearest function-like node enclosing `node`, including object-literal methods. */
function enclosingFunction(node: Node): Node | null {
  for (let n = node.parent; n; n = n.parent) {
    if (FUNCTION_NODES.has(n.name) || (n.name === 'Property' && n.getChild('ParamList'))) return n
  }
  return null
}

/**
 * Lezer always parses `yield` and `await` as operators, so a following `/` starts a regular
 * expression. Outside a generator or async function, browsers treat them as plain identifiers in
 * sloppy code and read that `/` as division, so the two disagree on what is code. Flag any such use.
 */
function isMisparsedKeywordExpression(node: Node): boolean {
  const modifier = node.name === 'YieldExpression' ? 'Star' : node.name === 'AwaitExpression' ? 'async' : null
  if (!modifier) return false
  const fn = enclosingFunction(node)
  return !fn || fn.from === 0 || !fn.getChild(modifier)
}

/**
 * Turn every line terminator into `\n`. Lezer only ends `//` comments at `\n`, but browsers also end
 * them at `\r`, U+2028 and U+2029, so validate and register the same normalized source.
 */
export function normalizeLineTerminators(code: string): string {
  return code.replace(/\r\n?|[\u2028\u2029]/g, '\n')
}

/** Whether `pos` in `source` sits inside a string, template text, regular expression or comment. */
function isInsideLiteral(tree: Tree, pos: number): boolean {
  for (let node: Node | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === 'Interpolation') return false
    if (LITERAL_NODES.has(node.name) && node.from < pos) return true
  }
  return false
}

/** Whether only spaces, tabs or the end of a block comment precede `index` on its line. */
function startsLine(source: string, index: number): boolean {
  let i = index
  while (i > 0 && /[^\S\n]/.test(source[i - 1])) i--
  return i === 0 || source[i - 1] === '\n' || source.startsWith('*/', i - 2)
}

/**
 * Classic scripts treat `<!--` and a line-leading `-->` as line comments, but Lezer parses them as
 * operators, so a body could hide its closing brace from the check. Find any such marker outside
 * strings, regular expressions and comments.
 */
function hasHtmlComment(source: string, tree: Tree): boolean {
  for (const match of source.matchAll(/<!--|-->/g)) {
    const index = match.index!
    if (match[0] === '-->' && !startsLine(source, index)) continue
    if (!isInsideLiteral(tree, index)) return true
  }
  return false
}

/**
 * Whether `code` parses as exactly one standalone function body. Rejects syntax errors and bodies
 * that close the wrapping function early to run code outside it (for example `},x:alert(1),y:function(){`),
 * and `yield`/`await` outside a generator or async function, where Lezer and browsers parse differently.
 * Expects line terminators already normalized with `normalizeLineTerminators`.
 * Uses Lezer rather than `new Function`, which MV3 service workers block, so early errors such as
 * duplicate `let` declarations aren't caught; each handler is registered as its own script for that.
 */
export function isValidFunctionBody(code: string): boolean {
  if (/[\r\u2028\u2029]/.test(code)) return false
  const source = PREFIX + code + SUFFIX
  const tree = parser.parse(source)
  let hasError = false
  tree.iterate({
    enter(ref) {
      if (ref.type.isError || isMisparsedKeywordExpression(ref.node)) hasError = true
      return !hasError
    },
  })
  if (hasError || hasHtmlComment(source, tree)) return false
  const statement = tree.topNode.firstChild
  return (
    statement?.name === 'FunctionDeclaration' &&
    statement.from === 0 &&
    statement.to === source.length &&
    statement.nextSibling === null
  )
}
