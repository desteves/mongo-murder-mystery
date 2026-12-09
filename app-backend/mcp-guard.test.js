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
