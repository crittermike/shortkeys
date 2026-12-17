import { parser } from '@lezer/javascript'

type Tree = ReturnType<typeof parser.parse>

const PREFIX = 'function f(){'
const SUFFIX = '\n}'

// Nodes whose text is never code, so HTML-comment markers inside them are harmless.
const LITERAL_NODES = new Set(['String', 'TemplateString', 'RegExp', 'LineComment', 'BlockComment'])

const FUNCTION_NODES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration'])

type Node = ReturnType<Tree['resolveInner']>

/**
 * The nearest function-like node whose body encloses `node`, including object-literal methods.
 * Names (computed `[...]` keys run in the enclosing scope) and parameters don't count as the body.
 */
function enclosingFunction(node: Node): Node | null {
  for (let child = node, n = node.parent; n; child = n, n = n.parent) {
    if (!FUNCTION_NODES.has(n.name) && !(n.name === 'Property' && n.getChild('ParamList'))) continue
    const body = n.lastChild
    if (body && body.from === child.from && body.to === child.to) return n
  }
  return null
}

/**
 * An arrow function with a block body can't be an operand, so browsers end the expression after its
 * `}` and read a following `/` as the start of a regular expression. Lezer reads it as division, so
 * the two disagree on what is code. Flag any such arrow followed by `/`.
 */
function isArrowFollowedBySlash(node: Node, source: string, tree: Tree): boolean {
  if (node.name !== 'ArrowFunction' || node.lastChild?.name !== 'Block') return false
  let pos = node.to
  for (;;) {
    while (pos < source.length && /\s/.test(source[pos])) pos++
    const next = tree.resolveInner(pos, 1)
    if ((next.name !== 'LineComment' && next.name !== 'BlockComment') || next.from !== pos) break
    pos = next.to
  }
  return source[pos] === '/'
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

/** Whether `pos` sits in the text of a string or template literal, outside any `${}` interpolation. */
function isInsideStringText(tree: Tree, pos: number): boolean {
  for (let node: Node | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === 'Interpolation') return false
    if ((node.name === 'String' || node.name === 'TemplateString') && node.from < pos) return true
  }
  return false
}

/**
 * Turn every line terminator into `\n`. Lezer only ends `//` comments at `\n`, but browsers also end
 * them at `\r`, U+2028 and U+2029, so validate and register the same normalized source. Inside string
 * and template literals, where U+2028 and U+2029 are text to both parsers, they stay as they are, so
 * cooked values and the raw text tagged templates see are unchanged. CR and CRLF still become `\n`:
 * templates already read them that way, and strings can't hold them in browsers either. The result
 * is still validated, so a literal misjudged here can only get a body rejected, never let one through.
 */
export function normalizeLineTerminators(code: string): string {
  if (!/[\r\u2028\u2029]/.test(code)) return code
  const tree = parser.parse(PREFIX + code + SUFFIX)
  return code.replace(/\r\n?|[\u2028\u2029]/g, (match, offset: number) =>
    match[0] !== '\r' && isInsideStringText(tree, PREFIX.length + offset) ? match : '\n',
  )
}

/** Whether `pos` in `source` sits inside a string, template text, regular expression or comment. */
function isInsideLiteral(tree: Tree, pos: number): boolean {
  for (let node: Node | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === 'Interpolation') return false
    if (LITERAL_NODES.has(node.name) && node.from < pos) return true
  }
  return false
}

/**
 * Whether a `-->` at `index` starts a line for HTML-comment purposes: only spaces, tabs and block
 * comments precede it on its line, or a preceding block comment spans a line break.
 */
function startsLine(source: string, tree: Tree, index: number): boolean {
  let i = index
  for (;;) {
    while (i > 0 && /[^\S\n]/.test(source[i - 1])) i--
    if (i === 0 || source[i - 1] === '\n') return true
    if (!source.startsWith('*/', i - 2)) return false
    const comment = tree.resolveInner(i - 1, -1)
    // When unsure what the `*/` closes, assume a comment, which rejects the body.
    if (comment.name !== 'BlockComment' || comment.to !== i) return true
    if (source.slice(comment.from, comment.to).includes('\n')) return true
    i = comment.from
  }
}

/**
 * Classic scripts treat `<!--` and a line-leading `-->` as line comments, but Lezer parses them as
 * operators, so a body could hide its closing brace from the check. Find any such marker outside
 * strings, regular expressions and comments.
 */
function hasHtmlComment(source: string, tree: Tree): boolean {
  for (const match of source.matchAll(/<!--|-->/g)) {
    const index = match.index!
    if (match[0] === '-->' && !startsLine(source, tree, index)) continue
    if (!isInsideLiteral(tree, index)) return true
  }
  return false
}

/**
 * Whether `code` parses as exactly one standalone function body. Rejects syntax errors and bodies
 * that close the wrapping function early to run code outside it (for example `},x:alert(1),y:function(){`),
 * and `yield`/`await` outside a generator or async function or `/` after a block-bodied arrow, where
 * Lezer and browsers parse differently. Line and paragraph separators may only appear in string or
 * template text. Expects line terminators already normalized with `normalizeLineTerminators`.
 * Uses Lezer rather than `new Function`, which MV3 service workers block, so early errors such as
 * duplicate `let` declarations aren't caught; each handler is registered as its own script for that.
 */
export function isValidFunctionBody(code: string): boolean {
  if (code.includes('\r')) return false
  const source = PREFIX + code + SUFFIX
  const tree = parser.parse(source)
  for (const match of source.matchAll(/[\u2028\u2029]/g)) {
    if (!isInsideStringText(tree, match.index!)) return false
  }
  let hasError = false
  tree.iterate({
    enter(ref) {
      const node = ref.node
      if (ref.type.isError || isMisparsedKeywordExpression(node) || isArrowFollowedBySlash(node, source, tree)) hasError = true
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
