const { checkToolCall, GAME_COLLECTIONS } = require('./mcp-guard');

const ok = (args) => expect(checkToolCall(args)).toEqual({ ok: true });
const denied = (args, pattern) => {
  const verdict = checkToolCall(args);
  expect(verdict.ok).toBe(false);
  if (pattern) expect(verdict.reason).toMatch(pattern);
};

describe('mcp-guard: what the agent may ask the data server', () => {
  test('the four game collections can be read', () => {
    for (const collection of GAME_COLLECTIONS) {
      ok({ tool: 'find', collection, filter: { name: 'Ann' }, limit: 5 });
      ok({ tool: 'count', collection, filter: {} });
    }
    ok({ tool: 'list-collections', database: 'mmm_AI' });
    ok({ tool: 'aggregate', collection: 'person', pipeline: [{ $match: { age: { $gt: 30 } } }, { $group: { _id: '$city', n: { $sum: 1 } } }] });
  });

  test('the solution collection and its database are unreachable', () => {
    denied({ tool: 'find', collection: 'solution', filter: {} }, /collections are available/);
    denied({ tool: 'find', database: 'mmm', collection: 'solution', filter: {} }, /Only the mmm_AI database/);
    denied({ tool: 'find', database: 'mmm', collection: 'crime', filter: {} }, /Only the mmm_AI database/);
    denied({ tool: 'list-collections', database: 'mmm' }, /Only the mmm_AI database/);
    denied({ tool: 'count', database: 'admin', collection: 'crime' });
  });

  test('other players\' conversation history and unknown collections are unreachable', () => {
    denied({ tool: 'find', collection: 'agent_memory', filter: {} });
    denied({ tool: 'find', collection: 'system.users', filter: {} });
    denied({ tool: 'find', filter: {} }); // no collection
    denied({ tool: 'find', collection: { $ne: null }, filter: {} });
  });

  test('tools outside the allowlist are refused', () => {
    for (const tool of ['list-databases', 'insert-many', 'drop-collection', 'update-many', 'delete-many', 'export', 'connect', 'atlas-list-orgs', undefined]) {
      denied({ tool, collection: 'crime' }, /not allowed/);
    }
  });

  test('operators that run code, write or join are refused anywhere', () => {
    denied({ tool: 'find', collection: 'crime', filter: { $where: 'sleep(1000)' } }, /\$where/);
    denied({ tool: 'find', collection: 'crime', filter: { $expr: { $function: { body: 'x', args: [], lang: 'js' } } } }, /\$function/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $lookup: { from: 'solution', localField: 'a', foreignField: 'b', as: 'c' } }] }, /\$lookup/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $match: {} }, { $out: 'copy' }] }, /\$out/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $merge: { into: 'person' } }] }, /\$merge/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $unionWith: 'solution' }] }, /\$unionWith/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $graphLookup: { from: 'solution' } }] }, /\$graphLookup/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $facet: { a: [{ $lookup: { from: 'solution' } }] } }] }, /\$lookup/);
  });

  test('only read-shaped pipeline stages are allowed', () => {
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $collStats: { count: {} } }] }, /\$collStats/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $indexStats: {} }] }, /\$indexStats/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $currentOp: {} }] }, /\$currentOp/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $match: {}, $limit: 1 }] }, /exactly one/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: 'x' }, /array of stages/);
    denied({ tool: 'aggregate', collection: 'crime', pipeline: [{ $facet: { a: [{ $collStats: {} }] } }] }, /\$collStats/);
    ok({ tool: 'aggregate', collection: 'crime', pipeline: [{ $facet: { a: [{ $match: {} }], b: [{ $count: 'n' }] } }] });
  });

  test('missing arguments do not crash the guard', () => {
    expect(checkToolCall(undefined).ok).toBe(false);
    expect(checkToolCall({}).ok).toBe(false);
  });
});

describe('boundCall', () => {
  const { boundCall, MAX_DOCUMENTS } = require('./mcp-guard');
  test('find is limited to 100 documents and never below 1', () => {
    expect(boundCall('find', { limit: 5000 }).limit).toBe(MAX_DOCUMENTS);
    expect(boundCall('find', {}).limit).toBe(MAX_DOCUMENTS);
    expect(boundCall('find', { limit: 0 }).limit).toBe(1);
    expect(boundCall('find', { limit: 7 }).limit).toBe(7);
  });
  test('aggregate gets a trailing $limit and does not mutate the input', () => {
    const pipeline = [{ $match: {} }];
    expect(boundCall('aggregate', { pipeline }).pipeline).toEqual([{ $match: {} }, { $limit: MAX_DOCUMENTS }]);
    expect(pipeline).toHaveLength(1);
  });
  test('count loses limit; the byte cap is only added for atlas find/aggregate', () => {
    expect(boundCall('count', { query: {}, limit: 3 })).toEqual({ query: {} });
    expect(boundCall('find', {}, { atlas: true }).responseBytesLimit).toBe(1_000_000);
    expect(boundCall('find', {}).responseBytesLimit).toBeUndefined();
    expect(boundCall('count', {}, { atlas: true }).responseBytesLimit).toBeUndefined();
  });
});

describe('filterListCollections', () => {
  const { filterListCollections } = require('./mcp-guard');
  test('hides agent_memory and any non-game collection from the model', () => {
    const out = filterListCollections({
      content: [{ type: 'text', text: 'crime, agent_memory' }],
      structuredContent: { collections: [{ name: 'crime' }, { name: 'agent_memory' }, { name: 'person' }, { name: 'other' }] },
    });
    expect(out.structuredContent.collections).toEqual([{ name: 'crime' }, { name: 'person' }]);
    expect(JSON.stringify(out)).not.toMatch(/agent_memory|other/);
  });
  test('falls back to the fixed game list when the server answers in an unknown shape', () => {
    const out = filterListCollections({ content: [{ type: 'text', text: 'agent_memory' }] });
    expect(JSON.stringify(out)).not.toMatch(/agent_memory/);
    expect(out.structuredContent.collections).toHaveLength(4);
  });
});
