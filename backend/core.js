import { initial, copy, legalMoves, applyMove } from '../docs/src/engine.js';
const clean = (v) =>
  String(v || 'بازیکن')
    .replaceAll('آزمایش', '')
    .trim()
    .slice(0, 24) || 'بازیکن';
const json = (v, status = 200) =>
  Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (m) => {
  throw new Error(m);
};
function diceRoll() {
  let n;
  do {
    n = crypto.getRandomValues(new Uint8Array(1))[0];
  } while (n >= 252);
  return (n % 6) + 1;
}
function tick(s) {
  if (s.status === 'playing' && s.winner === null && !s.opening) {
    const now = Date.now();
    s.time[s.turn] = Math.max(0, s.time[s.turn] - (now - s.at));
    s.at = now;
    if (s.time[s.turn] === 0) {
      s.winner = 1 - s.turn;
      s.reason = 'time';
      s.status = 'finished';
    }
  }
}
function view(s, token, version) {
  const safe = copy(s);
  safe.players = s.players.map((p) => (p ? { name: clean(p.name) } : null));
  safe.history = s.history.map((entry) => ({
    ...entry,
    text: entry.text.replaceAll('آزمایش', '').trim(),
  }));
  safe.you = s.players.findIndex((p) => p?.token === token);
  safe.version = version;
  safe.serverNow = Date.now();
  return safe;
}
export async function api(request, env) {
  const u = new URL(request.url);
  if (
    request.method === 'POST' &&
    request.headers.get('origin') &&
    request.headers.get('origin') !== u.origin
  )
    return json({ error: 'درخواست نامعتبر' }, 403);
  const token =
    request.headers.get('Authorization')?.replace('Bearer ', '') || '';
  if (!/^[a-f0-9-]{36}$/.test(token))
    return json({ error: 'شناسه دستگاه معتبر نیست' }, 401);
  try {
    let body = {};
    if (request.method === 'POST') {
      if (Number(request.headers.get('content-length')) > 4096)
        return json({ error: 'درخواست بزرگ است' }, 413);
      body = await request.json();
    }
    if (u.pathname === '/api/create' && request.method === 'POST') {
      const s = {
        ...initial(),
        players: [{ name: clean(body.name), token }, null],
        status: 'waiting',
        time: [600000, 600000],
        at: Date.now(),
        round: 1,
        rematch: [],
      };
      const mins = [5, 10, 15].includes(+body.minutes) ? +body.minutes : 10;
      s.time = [mins * 60000, mins * 60000];
      s.minutes = mins;
      for (let a = 0; a < 4; a++) {
        const bytes = crypto.getRandomValues(new Uint8Array(8));
        const code = Array.from(
          bytes,
          (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32],
        ).join('');
        try {
          await env.DB.prepare(
            'INSERT INTO rooms (code,state,version,created_at) VALUES (?,?,0,?)',
          )
            .bind(code, JSON.stringify(s), Date.now())
            .run();
          return json({ code, ...view(s, token, 0) });
        } catch (e) {
          if (e.message !== 'ROOM_CODE_COLLISION' || a === 3) throw e;
        }
      }
    }
    const code = (body.code || u.searchParams.get('code') || '').toUpperCase();
    if (!/^[A-Z2-9]{8}$/.test(code))
      return json({ error: 'کد اتاق باید ۸ حرف باشد' }, 400);
    const row = await env.DB.prepare(
      'SELECT state,version FROM rooms WHERE code=?',
    )
      .bind(code)
      .first();
    if (!row)
      return json({ error: 'این اتاق پیدا نشد؛ کد را بررسی کنید' }, 404);
    const s = JSON.parse(row.state);
    let p = s.players.findIndex((p) => p?.token === token);
    if (u.pathname === '/api/join' && request.method === 'POST') {
      if (p === -1) {
        if (s.players[1]) fail('این اتاق پر است');
        s.players[1] = { name: clean(body.name), token };
        s.status = 'playing';
        s.at = Date.now();
        p = 1;
      }
    } else if (p === -1) return json({ error: 'ابتدا به اتاق بپیوندید' }, 403);
    const persistedWinner = s.winner;
    tick(s);
    if (
      u.pathname === '/api/action' &&
      request.method === 'POST' &&
      s.winner === null
    ) {
      if (s.status !== 'playing') fail('منتظر ورود دوستتان هستیم');
      if (p !== s.turn && !s.opening && body.action !== 'resign')
        fail('نوبت شما نیست');
      if (body.version !== row.version)
        return json({ error: 'بازی به‌روز شد؛ دوباره تلاش کنید' }, 409);
      const a = body.action;
      if (a === 'roll') {
        if (s.rolled.length)
          fail(
            'این نوبت تاس ریخته‌اید؛ حرکت‌ها را انجام دهید و نوبت را تمام کنید',
          );
        let values;
        do {
          values = [diceRoll(), diceRoll()];
        } while (s.opening && values[0] === values[1]);
        if (s.opening) {
          s.turn = values[0] > values[1] ? 0 : 1;
          s.opening = false;
          s.at = Date.now();
        }
        s.rolled = values;
        s.dice = values[0] === values[1] ? Array(4).fill(values[0]) : values;
        s.undo = [];
        s.history.unshift({
          text: s.players[s.turn].name + ' تاس ریخت',
          dice: values,
        });
        s.history = s.history.slice(0, 8);
      } else if (a === 'move') {
        const m = legalMoves(s).find(
          (m) => m.from === body.from && m.to === body.to && m.die === body.die,
        );
        if (!m) fail('این حرکت مجاز نیست');
        s.undo.push({ points: s.points, bar: s.bar, off: s.off, dice: s.dice });
        const next = applyMove(s, m);
        Object.assign(s, {
          points: next.points,
          bar: next.bar,
          off: next.off,
          dice: next.dice,
        });
        if (s.off[s.turn] === 15) {
          s.winner = s.turn;
          s.status = 'finished';
          s.reason = 'bearoff';
        }
      } else if (a === 'undo') {
        const last = s.undo.pop();
        if (!last) fail('حرکتی برای بازگشت وجود ندارد');
        Object.assign(s, last);
      } else if (a === 'end') {
        if (!s.rolled.length || legalMoves(s).length)
          fail('همه حرکت‌های ممکن را انجام دهید');
        s.turn = 1 - s.turn;
        s.dice = [];
        s.rolled = [];
        s.undo = [];
        s.at = Date.now();
      } else if (a === 'resign') {
        s.winner = 1 - p;
        s.reason = 'resign';
        s.status = 'finished';
      } else fail('عملیات نامعتبر');
    }
    if (u.pathname === '/api/rematch' && request.method === 'POST') {
      if (s.winner === null) fail('بازی هنوز تمام نشده');
      if (!s.rematch.includes(p)) s.rematch.push(p);
      if (s.rematch.length === 2) {
        const fresh = initial();
        Object.assign(s, fresh, {
          time: [s.minutes * 60000, s.minutes * 60000],
          status: 'playing',
          round: s.round + 1,
          at: Date.now(),
          rematch: [],
        });
      }
    }
    if (
      request.method === 'GET' &&
      (s.winner === null || persistedWinner !== null)
    )
      return json({ code, ...view(s, token, row.version) });
    const result = await env.DB.prepare(
      'UPDATE rooms SET state=?,version=version+1 WHERE code=? AND version=?',
    )
      .bind(JSON.stringify(s), code, row.version)
      .run();
    if (!result.meta.changes)
      return json({ error: 'بازی به‌روز شد؛ دوباره تلاش کنید' }, 409);
    return json({ code, ...view(s, token, row.version + 1) });
  } catch (e) {
    if (e.code?.startsWith('AppDatabase')) throw e;
    return json(
      {
        error: /D1|SQL|database/i.test(e.message)
          ? 'ارتباط با بازی برقرار نشد؛ دوباره تلاش کنید'
          : e.message,
      },
      400,
    );
  }
}
