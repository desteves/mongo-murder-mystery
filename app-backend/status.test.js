jest.mock('./database', () => jest.fn());
jest.mock('./database-ai', () => jest.fn().mockRejectedValue(new Error('no ai db')));
const { runChecks } = require('./status');

describe('runChecks', () => {
  it('reports the worst state overall and hides error internals', async () => {
    const r = await runChecks([
      { id: 'a', name: 'A', run: async () => ({ state: 'up' }) },
      { id: 'b', name: 'B', run: async () => ({ state: 'degraded', detail: 'slow' }) },
      { id: 'c', name: 'C', run: async () => { throw new Error('mongodb://user:secret@host'); } }
    ]);
    expect(r.overall).toBe('down');
    expect(r.services.map((s) => s.state)).toEqual(['up', 'degraded', 'down']);
    expect(JSON.stringify(r)).not.toContain('secret');
    expect(r.checkedAt).toBeTruthy();
  });

  it('is up when everything is up', async () => {
    const r = await runChecks([{ id: 'a', name: 'A', run: async () => ({ state: 'up' }) }]);
    expect(r.overall).toBe('up');
  });
});
