import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toShell } from './shell.js'

test('find keeps filter, projection and limit', () => {
  assert.equal(toShell({ tool: 'find', collection: 'crime', filter: { type: 'murder' }, projection: { city: 1 }, limit: 5 }),
    'db.crime.find({"type":"murder"}, {"city":1}).limit(5)')
})

test('count is written as find(filter).count(), the form the query box runs', () => {
  assert.equal(toShell({ tool: 'count', collection: 'person', filter: {} }), 'db.person.find({}).count()')
  assert.equal(toShell({ tool: 'count', collection: 'person', filter: { age: { $gt: 30 } } }), 'db.person.find({"age":{"$gt":30}}).count()')
})

test('aggregate, list-collections and unknown tools', () => {
  assert.equal(toShell({ tool: 'aggregate', collection: 'crime', pipeline: [{ $limit: 1 }] }), 'db.crime.aggregate([{"$limit":1}])')
  assert.equal(toShell({ tool: 'list-collections' }), 'db.getCollectionNames()')
  assert.equal(toShell({ tool: 'mystery' }), '// mystery')
})
