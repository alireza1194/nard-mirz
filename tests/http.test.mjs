import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createNardServer } from '../standalone.mjs';
import { legalMoves } from '../docs/src/engine.js';

test('portable server: persistent rooms, idempotent creation, two actors, moves and CORS', async () => {
  const folder = fs.mkdtempSync(path.join(process.cwd(), '.test-data-'));
  const databasePath = path.join(folder, 'rooms.sqlite');
  let server;
  async function start() {
    server = createNardServer({ databasePath });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function close() {
    await new Promise((resolve) => server.close(resolve));
  }
  let base = await start();
  const tokens = [
    crypto.randomUUID(),
    crypto.randomUUID(),
    crypto.randomUUID(),
  ];
  async function call(route, actor, payload, requestId = crypto.randomUUID()) {
    const r = await fetch(base + '/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://alireza1194.github.io',
      },
      body: JSON.stringify({ route, token: tokens[actor], payload, requestId }),
    });
    return { status: r.status, data: await r.json() };
  }
  try {
    const requestId = crypto.randomUUID();
    const first = await call(
      'create',
      0,
      { name: 'سپید', minutes: 10 },
      requestId,
    );
    assert.equal(first.status, 200);
    const code = first.data.code;
    assert.equal(
      (await call('create', 0, { name: 'سپید', minutes: 10 }, requestId)).data
        .code,
      code,
    );
    assert.equal(
      (await call('create', 1, { name: 'سیاه' }, requestId)).status,
      409,
    );
    let s = (await call('join', 1, { code, name: 'سیاه' })).data;
    assert.equal(s.status, 'playing');
    assert.equal((await call('state', 2, { code })).status, 403);
    s = (await call('action', 0, { code, action: 'roll', version: s.version }))
      .data;
    const actor = s.turn,
      move = legalMoves(s)[0];
    s = (
      await call('action', actor, {
        code,
        action: 'move',
        version: s.version,
        ...move,
      })
    ).data;
    const points = s.points;
    await close();
    base = await start();
    const restored = (await call('state', actor, { code })).data;
    assert.deepEqual(restored.points, points);
    assert.equal(restored.players[0].name, 'سپید');
    const preflight = await fetch(base + '/api/rpc', {
      method: 'OPTIONS',
      headers: { Origin: 'https://alireza1194.github.io' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      'https://alireza1194.github.io',
    );
    assert.equal(
      (
        await fetch(base + '/api/rpc', {
          method: 'POST',
          headers: { Origin: 'https://other.invalid' },
          body: '{}',
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(base + '/assets/board-mirz.webp')).headers.get(
        'content-type',
      ),
      'image/webp',
    );
    assert((await (await fetch(base + '/')).text()).includes('نرد میرز'));
  } finally {
    await close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
