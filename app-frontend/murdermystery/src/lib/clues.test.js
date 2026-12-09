import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clueChecklist, CLUE_LABELS } from './clues.js'

test('the checklist is built from one source for the Notes and the case log', () => {
  const [crime, people] = clueChecklist({ crime: false, person: 0 })
  assert.deepEqual([crime.mark, crime.text, crime.done], ['⬜', CLUE_LABELS.crime, false])
  assert.deepEqual([people.mark, people.text, people.short], ['⬜', 'People of interest found: 0 of 3', 'People 0/3'])
})

test('found clues are ticked', () => {
  const [crime, people] = clueChecklist({ crime: true, person: 2 })
  assert.equal(crime.mark, '✅')
  assert.equal(people.mark, '✅')
  assert.equal(people.text, 'People of interest found: 2 of 3')
})

test('missing or odd input does not throw', () => {
  assert.equal(clueChecklist(undefined)[1].text, 'People of interest found: 0 of 3')
})
