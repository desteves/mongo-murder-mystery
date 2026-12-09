import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAnswer, parseInline } from './answer.js'

test('plain text becomes one paragraph and keeps line breaks', () => {
  assert.deepEqual(parseAnswer('one\ntwo'), [{ type: 'p', parts: [{ t: 'text', v: 'one\ntwo' }] }])
})

test('inline code, bold and ObjectIds are split out', () => {
  assert.deepEqual(parseInline('see `db.x.find()` and **this** id 507f1f77bcf86cd799439011 ok'), [
    { t: 'text', v: 'see ' },
    { t: 'code', v: 'db.x.find()' },
    { t: 'text', v: ' and ' },
    { t: 'strong', v: 'this' },
    { t: 'text', v: ' id ' },
    { t: 'code', v: '507f1f77bcf86cd799439011' },
    { t: 'text', v: ' ok' },
  ])
})

test('bullet and numbered lists become list blocks, blank lines end them', () => {
  const blocks = parseAnswer('Found:\n- Ann\n- Bob\n\n1. first\n2. second')
  assert.equal(blocks[0].type, 'p')
  assert.equal(blocks[1].type, 'ul')
  assert.equal(blocks[1].items.length, 2)
  assert.equal(blocks[2].type, 'ol')
  assert.equal(blocks[2].items[1].parts[0].v, 'second')
})

test('an ordered list keeps the number it starts at', () => {
  assert.equal(parseAnswer('3. third\n4. fourth')[0].start, 3)
})

test('indented list items are marked as nested', () => {
  const [list] = parseAnswer('- top\n  - child\n- next')
  assert.deepEqual(list.items.map((i) => i.depth), [0, 1, 0])
})

test('a bullet nested under a numbered step stays in one list', () => {
  const blocks = parseAnswer('1. first\n   - detail\n2. second')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].type, 'ol')
  assert.deepEqual(blocks[0].items.map((i) => i.depth), [0, 1, 0])
})

test('headings become a bold paragraph', () => {
  assert.deepEqual(parseAnswer('## Suspects'), [{ type: 'p', parts: [{ t: 'strong', v: 'Suspects' }] }])
})

test('fenced code becomes a pre block and is never parsed inside', () => {
  const blocks = parseAnswer('Run:\n```js\ndb.crime.find({})\n- not a list\n```\nDone')
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'pre', 'p'])
  assert.equal(blocks[1].text, 'db.crime.find({})\n- not a list')
})

test('an unclosed fence still renders as code', () => {
  assert.deepEqual(parseAnswer('```\ndb.x.find()'), [{ type: 'pre', text: 'db.x.find()' }])
})

test('a Markdown table becomes head and rows', () => {
  const [table] = parseAnswer('| name | id |\n|---|---|\n| Ann | 1 |\n| Bob | 2 |')
  assert.equal(table.type, 'table')
  assert.equal(table.head[0][0].v, 'name')
  assert.equal(table.rows.length, 2)
  assert.equal(table.rows[1][0][0].v, 'Bob')
})

test('a pipe line without a rule row stays a paragraph', () => {
  assert.equal(parseAnswer('| just | text |')[0].type, 'p')
})

test('markup in the model output stays text (never HTML)', () => {
  const [p] = parseAnswer('<img src=x onerror=alert(1)> <script>x</script>')
  assert.ok(p.parts.every((part) => part.t === 'text'))
  assert.equal(p.parts[0].v, '<img src=x onerror=alert(1)> <script>x</script>')
  const [pre] = parseAnswer('```\n<script>x</script>\n```')
  assert.equal(pre.text, '<script>x</script>')
})

test('empty or missing input gives no blocks', () => {
  assert.deepEqual(parseAnswer(''), [])
  assert.deepEqual(parseAnswer(undefined), [])
})
