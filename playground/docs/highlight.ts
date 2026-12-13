/**
 * A tiny TypeScript highlighter, enough for short API examples.
 */
const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'of', 'in', 'new', 'import',
  'export', 'from', 'type', 'interface', 'extends', 'await', 'async', 'true', 'false', 'null',
  'undefined', 'as', 'void', 'class', 'this', 'switch', 'case', 'break', 'default', 'typeof',
])
const TYPES = new Set(['string', 'number', 'boolean', 'unknown', 'Record', 'Partial', 'Promise', 'Window', 'Element'])

const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Z_$][\w$]*)(?=\s*\()|([A-Z_$][\w$]*)/gi

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function highlight(code: string) {
  let out = ''
  let last = 0
  for (const m of code.matchAll(TOKEN)) {
    out += escape(code.slice(last, m.index))
    last = m.index! + m[0].length
    const [text, comment, str, num, call, word] = m
    let cls = ''
    if (comment)
      cls = 'c'
    else if (str)
      cls = 's'
    else if (num)
      cls = 'n'
    else if (call)
      cls = KEYWORDS.has(call) ? 'k' : 'f'
    else if (word)
      cls = KEYWORDS.has(word) ? 'k' : TYPES.has(word) || /^[A-Z]/.test(word) ? 't' : ''
    out += cls ? `<span class="${cls}">${escape(text)}</span>` : escape(text)
  }
  return out + escape(code.slice(last))
}

/**
 * Cut `// #region name` ... `// #endregion name` out of a source file.
 */
export function region(source: string, name: string) {
  const re = new RegExp(`^[ \\t]*// #region ${name}\\r?\\n([\\s\\S]*?)\\r?\\n[ \\t]*// #endregion ${name}`, 'm')
  const m = source.match(re)
  if (!m)
    return `// region "${name}" not found`
  const lines = m[1].split(/\r?\n/)
  const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.length - l.trimStart().length))
  return lines.map(l => l.slice(indent)).join('\n')
}
