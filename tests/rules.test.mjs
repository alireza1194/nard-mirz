import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import {
  initial,
  rawMoves,
  legalMoves,
  applyMove,
  pip,
} from '../docs/src/engine.js';
import { api } from '../backend/core.js';
import { sqliteAdapter } from './sqlite-adapter.mjs';
const bare = (turn = 0) => ({
  ...initial(),
  points: Array(24).fill(0),
  turn,
  opening: false,
});
test('standard setup conserves 15 checkers per player and 167 pips', () => {
  const s = initial();
  assert.equal(
    s.points.reduce((n, p) => n + Math.max(0, p), 0),
    15,
  );
  assert.equal(
    s.points.reduce((n, p) => n + Math.max(0, -p), 0),
    15,
  );
  assert.equal(pip(s, 0), 167);
  assert.equal(pip(s, 1), 167);
});
test('hits, blocked points and compulsory bar entry', () => {
  const s = bare();
  s.points[5] = 1;
  s.points[3] = -1;
  s.points[2] = -2;
  s.dice = [2, 3];
  assert(rawMoves(s, 2).some((m) => m.from === 5 && m.to === 3));
  assert(!rawMoves(s, 3).some((m) => m.from === 5));
  const hit = applyMove(s, { from: 5, to: 3, die: 2 });
  assert.equal(hit.bar[1], 1);
  assert.equal(hit.points[3], 1);
  s.bar[0] = 1;
  assert(rawMoves(s, 2).every((m) => m.from === 24 && m.to === 22));
});
test('bearoff requires all checkers home and overshoot only from furthest', () => {
  const s = bare();
  s.points[2] = 1;
  s.points[4] = 1;
  assert(!rawMoves(s, 6).some((m) => m.from === 2));
  assert(rawMoves(s, 6).some((m) => m.from === 4 && m.to === 25));
  s.points[6] = 1;
  assert(!rawMoves(s, 6).some((m) => m.to === 25));
  const b = bare(1);
  b.points[21] = -1;
  assert(rawMoves(b, 3).some((m) => m.to === 25));
});
test('maximum dice use beats a premature bearoff', () => {
  const s = bare();
  s.points[0] = 1;
  s.points[1] = 1;
  s.dice = [1, 2];
  const m = legalMoves(s);
  assert(m.length > 0);
  for (const move of m) {
    const next = applyMove(s, move);
    assert(legalMoves(next).length > 0);
  }
});
test('higher die is mandatory when only one can be used', () => {
  const s = bare();
  s.points[0] = 1;
  s.dice = [1, 2];
  assert.deepEqual(legalMoves(s), [{ from: 0, to: 25, die: 2 }]);
});
test('random legal games conserve every checker and can reach a winner', () => {
  let s = initial();
  s.opening = false;
  for (let turn = 0; turn < 350; turn++) {
    const a = (turn % 6) + 1,
      b = ((turn * 7 + 3) % 6) + 1;
    s.dice = a === b ? [a, a, a, a] : [a, b];
    while (true) {
      const moves = legalMoves(s);
      if (!moves.length) break;
      s = applyMove(s, moves[(turn * 17) % moves.length]);
      for (let p = 0; p < 2; p++) {
        const sign = p === 0 ? 1 : -1;
        assert.equal(
          s.points.reduce((n, x) => n + (x * sign > 0 ? Math.abs(x) : 0), 0) +
            s.bar[p] +
            s.off[p],
          15,
        );
      }
      if (s.off[s.turn] === 15) return;
    }
    s.turn = 1 - s.turn;
  }
  assert.fail('simulation did not finish');
});
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE rooms (code TEXT PRIMARY KEY NOT NULL,state TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);',
  );
  const env = { DB: sqliteAdapter(db) };
  const tokens = [
    crypto.randomUUID(),
    crypto.randomUUID(),
    crypto.randomUUID(),
  ];
  async function call(route, p, data) {
    const r = await api(
      new Request('https://nard.test/api/' + route, {
        method: data ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer ' + tokens[p],
          'Content-Type': 'application/json',
          Origin: 'https://nard.test',
        },
        body: data ? JSON.stringify(data) : undefined,
      }),
      env,
    );
    return { status: r.status, ...(await r.json()) };
  }
  return { db, call };
}
test('online rooms: seats, auth, turn enforcement, undo, no reroll, CAS, rematch', async () => {
  const { call } = setup();
  let s = await call('create', 0, { name: 'سپید', minutes: 5 });
  assert.equal(s.status, 'waiting');
  assert(!JSON.stringify(s.players).includes('token'));
  const code = s.code;
  const unauth = await call('state?code=' + code, 2);
  assert.equal(unauth.status, 403);
  s = await call('join', 1, { code, name: 'سیاه' });
  assert.equal(s.status, 'playing');
  assert.equal((await call('join', 2, { code, name: 'سوم' })).status, 400);
  s = await call('action', 0, { code, action: 'roll', version: s.version });
  assert.equal(s.opening, false);
  assert.notEqual(s.rolled[0], s.rolled[1]);
  const p = s.turn;
  assert.equal(
    (await call('action', 1 - p, { code, action: 'end', version: s.version }))
      .status,
    400,
  );
  assert.equal(
    (await call('action', p, { code, action: 'roll', version: s.version }))
      .status,
    400,
  );
  assert.equal(
    (
      await call('action', p, {
        code,
        action: 'move',
        version: s.version,
        from: 200,
        to: 2,
        die: 1,
      })
    ).status,
    400,
  );
  const before = s.points,
    m = legalMoves(s)[0];
  s = await call('action', p, {
    code,
    action: 'move',
    version: s.version,
    ...m,
  });
  s = await call('action', p, { code, action: 'undo', version: s.version });
  assert.deepEqual(s.points, before);
  assert.equal(
    (
      await call('action', p, {
        code,
        action: 'move',
        version: s.version - 1,
        ...m,
      })
    ).status,
    409,
  );
  while (legalMoves(s).length) {
    s = await call('action', p, {
      code,
      action: 'move',
      version: s.version,
      ...legalMoves(s)[0],
    });
  }
  assert.equal(
    (await call('action', p, { code, action: 'roll', version: s.version }))
      .status,
    400,
  );
  s = await call('action', p, { code, action: 'end', version: s.version });
  assert.equal(s.turn, 1 - p);
  s = await call('action', p, { code, action: 'resign', version: s.version });
  assert.equal(s.winner, 1 - p);
  s = await call('rematch', 0, { code });
  assert.notEqual(s.winner, null);
  s = await call('rematch', 1, { code });
  assert.equal(s.winner, null);
  assert.equal(s.round, 2);
});
test('server clocks expire and persist a winner', async () => {
  const { call, db } = setup();
  let s = await call('create', 0, { name: 'A' });
  const code = s.code;
  await call('join', 1, { code, name: 'B' });
  const row = db.prepare('SELECT state FROM rooms WHERE code=?').get(code);
  const saved = JSON.parse(row.state);
  saved.opening = false;
  saved.at = Date.now() - 700000;
  db.prepare('UPDATE rooms SET state=? WHERE code=?').run(
    JSON.stringify(saved),
    code,
  );
  s = await call('state?code=' + code, 0);
  assert.equal(s.winner, 1);
  assert.equal(s.time[0], 0);
  assert.equal(s.status, 'finished');
});

test('photographic layout: every point stays clickable and opening colors match the reference', async () => {
  const { W, H, L, HALF, BAR, T, B, pointPosition, stackPosition, boardHit } =
    await import('../docs/src/geometry.js');
  for (let index = 0; index < 24; index++) {
    const p = pointPosition(index),
      y = p.top ? p.y + 35 : p.y - 35;
    assert.equal(boardHit(p.x, y), index);
    const stack = stackPosition(index, 15);
    assert(stack.y > T && stack.y < B);
  }
  const whiteBack = pointPosition(23),
    blackBack = pointPosition(0);
  assert(whiteBack.x < W / 2 && whiteBack.y > H / 2);
  assert(blackBack.x < W / 2 && blackBack.y < H / 2);
  assert.equal(boardHit(0, H / 2), -1);
  assert.equal(boardHit(W / 2, 0), -1);
  assert.equal(boardHit(L + HALF + BAR / 2, H / 2), 24);
  assert.equal(boardHit(W * 0.95, H * 0.8), 25);
});
test('player names and old room history never expose the removed placeholder', async () => {
  const { call, db } = setup();
  const removed = '\u0622\u0632\u0645\u0627\u06cc\u0634';
  let s = await call('create', 0, { name: removed + ' سپید' });
  assert.equal(s.players[0].name, 'سپید');
  const row = db.prepare('SELECT state FROM rooms WHERE code=?').get(s.code),
    saved = JSON.parse(row.state);
  saved.players[0].name = removed + ' سپید';
  saved.history = [{ text: removed + ' سپید تاس ریخت', dice: [2, 3] }];
  db.prepare('UPDATE rooms SET state=? WHERE code=?').run(
    JSON.stringify(saved),
    s.code,
  );
  s = await call('state?code=' + s.code, 0);
  assert(!JSON.stringify(s).includes(removed));
  assert.equal(s.history[0].text, 'سپید تاس ریخت');
});
