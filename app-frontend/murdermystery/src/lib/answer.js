// A tiny, safe renderer for the agent's answers. The model often replies with Markdown (lists, tables, fenced code, **bold**,
// `code`); showing those as literal symbols reads badly, and ids in the body face are easy to misread. This returns plain data
// for a Vue template to render (never HTML), so nothing the model writes can inject markup.
//
// Blocks:
//   { type: 'p', parts }
//   { type: 'ul' | 'ol', start?, items: [{ parts, depth }] }   depth 0 or 1 (an indented item)
//   { type: 'pre', text }                                       fenced code
//   { type: 'table', head: [parts], rows: [[parts]] }
// Inline parts: { t: 'text' | 'code' | 'strong', v }.

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\b[0-9a-f]{24}\b)/g // `code`, **bold**, or a 24-hex ObjectId (shown as code)
const BULLET = /^(\s*)[-*•]\s+(.*)$/
const NUMBERED = /^(\s*)(\d+)[.)]\s+(.*)$/
const HEADING = /^\s*#{1,6}\s+(.*)$/
const FENCE = /^\s*```/
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

export function parseInline(text) {
  const parts = []
  for (const piece of String(text).split(INLINE)) {
    if (!piece) continue
    if (piece.startsWith('`') && piece.endsWith('`') && piece.length > 2) parts.push({ t: 'code', v: piece.slice(1, -1) })
    else if (piece.startsWith('**') && piece.endsWith('**') && piece.length > 4) parts.push({ t: 'strong', v: piece.slice(2, -2) })
    else if (/^[0-9a-f]{24}$/.test(piece)) parts.push({ t: 'code', v: piece })
    else parts.push({ t: 'text', v: piece })
  }
  return parts
}

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => parseInline(c.trim()))

export function parseAnswer(text) {
  const blocks = []
  const lines = String(text ?? '').split(/\r?\n/)
  let paragraph = []
  let list = null
  let fence = null // lines of an open ``` block

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'p', parts: parseInline(paragraph.join('\n')) })
    paragraph = []
  }
  const flushList = () => {
    if (list) blocks.push(list)
    list = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (fence) {
      if (FENCE.test(line)) {
        blocks.push({ type: 'pre', text: fence.join('\n') })
        fence = null
      } else {
        fence.push(line)
      }
      continue
    }
    if (FENCE.test(line)) {
      flushParagraph()
      flushList()
      fence = []
      continue
    }

    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      flushParagraph()
      flushList()
      const head = cells(line)
      const rows = []
      i += 2
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(cells(lines[i++]))
      i -= 1
      blocks.push({ type: 'table', head, rows })
      continue
    }

    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    const heading = bullet || numbered ? null : HEADING.exec(line)
    if (bullet || numbered) {
      flushParagraph()
      const type = bullet ? 'ul' : 'ol'
      const indent = (bullet ? bullet[1] : numbered[1]).length
      const body = bullet ? bullet[2] : numbered[3]
      // An indented item belongs to the list above it, even when it uses the other marker (a bullet under a numbered step).
      if (!list || (list.type !== type && indent < 2)) {
        flushList()
        list = { type, items: [] }
        if (numbered) list.start = Number(numbered[2])
      }
      list.items.push({ parts: parseInline(body), depth: indent >= 2 ? 1 : 0 })
    } else if (heading) {
      flushParagraph()
      flushList()
      blocks.push({ type: 'p', parts: [{ t: 'strong', v: heading[1].trim() }] })
    } else if (!line.trim()) {
      flushParagraph()
      flushList()
    } else {
      flushList()
      paragraph.push(line)
    }
  }
  if (fence) blocks.push({ type: 'pre', text: fence.join('\n') }) // the model stopped before closing the fence
  flushParagraph()
  flushList()
  return blocks
}
