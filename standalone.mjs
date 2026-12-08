import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { api } from './backend/core.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, 'docs');
const routeNames = new Set(['create', 'join', 'state', 'action', 'rematch']);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
};

export function createNardServer({
  databasePath = path.join(root, '.data/rooms.sqlite'),
  allowedOrigins = ['https://alireza1194.github.io'],
} = {}) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY NOT NULL,state TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS rpc_receipts (id TEXT PRIMARY KEY NOT NULL,actor TEXT NOT NULL,payload TEXT NOT NULL,response TEXT NOT NULL,status INTEGER NOT NULL);',
  );
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => db.prepare(sql).get(...values) || null,
            run: async () => {
              try {
                return {
                  meta: {
                    changes: Number(db.prepare(sql).run(...values).changes),
                  },
                };
              } catch (cause) {
                if (
                  cause.code === 'ERR_SQLITE_ERROR' &&
                  String(cause.message).includes(
                    'UNIQUE constraint failed: rooms.code',
                  )
                )
                  throw new Error('ROOM_CODE_COLLISION');
                throw cause;
              }
            },
          };
        },
      };
    },
  };
  let serial = Promise.resolve();
  async function rpc(input) {
    if (
      !input ||
      !routeNames.has(input.route) ||
      !/^[a-f0-9-]{36}$/.test(input.token || '') ||
      !/^[a-f0-9-]{36}$/.test(input.requestId || '')
    ) {
      return { status: 400, data: { error: 'درخواست معتبر نیست' } };
    }
    const actor = digest(input.token),
      payload = input.payload || {},
      fingerprint = digest(JSON.stringify({ route: input.route, payload }));
    const previous = db
      .prepare(
        'SELECT actor,payload,response,status FROM rpc_receipts WHERE id=?',
      )
      .get(input.requestId);
    if (previous)
      return previous.actor === actor && previous.payload === fingerprint
        ? { status: previous.status, data: JSON.parse(previous.response) }
        : {
            status: 409,
            data: { error: 'این شناسه درخواست قبلاً استفاده شده است' },
          };
    const reading = input.route === 'state',
      url = new URL('https://nard.invalid/api/' + input.route);
    if (reading) url.searchParams.set('code', String(payload.code || ''));
    const request = new Request(url, {
      method: reading ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + input.token,
        'Content-Type': 'application/json',
      },
      ...(reading ? {} : { body: JSON.stringify(payload) }),
    });
    db.exec('BEGIN IMMEDIATE');
    try {
      const response = await api(request, { DB }),
        data = await response.json();
      if (!reading)
        db.prepare(
          'INSERT INTO rpc_receipts (id,actor,payload,response,status) VALUES (?,?,?,?,?)',
        ).run(
          input.requestId,
          actor,
          fingerprint,
          JSON.stringify(data),
          response.status,
        );
      db.exec('COMMIT');
      return { status: response.status, data };
    } catch (cause) {
      db.exec('ROLLBACK');
      throw cause;
    }
  }
  const server = http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    const ownOrigin =
      (request.headers['x-forwarded-proto'] || 'http') +
      '://' +
      request.headers.host;
    const allowed =
      !origin || origin === ownOrigin || allowedOrigins.includes(origin);
    if (origin && allowed)
      response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(request.url, ownOrigin);
    function send(data, status = 200) {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(data));
    }
    try {
      if (url.pathname === '/api/_healthcheck')
        return send({ message: 'Success' });
      if (url.pathname === '/api/rpc') {
        if (!allowed) return send({ error: 'این مبدأ مجاز نیست' }, 403);
        if (request.method === 'OPTIONS') {
          response.writeHead(204, {
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          });
          response.end();
          return;
        }
        if (request.method !== 'POST')
          return send({ error: 'روش درخواست معتبر نیست' }, 405);
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 16384) return send({ error: 'درخواست بزرگ است' }, 413);
          chunks.push(chunk);
        }
        let input;
        try {
          input = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          return send({ error: 'درخواست معتبر نیست' }, 400);
        }
        const task = serial.then(() => rpc(input));
        serial = task.catch(() => {});
        const result = await task;
        return send(result.data, result.status);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return send({ error: 'Not found' }, 404);
      if (url.pathname === '/config.js') {
        response.writeHead(200, { 'Content-Type': 'application/javascript' });
        response.end('window.NARD_CONFIG = { apiUrl: location.origin };');
        return;
      }
      const filename = path.resolve(
        publicRoot,
        '.' +
          decodeURIComponent(
            url.pathname === '/' ? '/index.html' : url.pathname,
          ),
      );
      if (
        !filename.startsWith(publicRoot + path.sep) ||
        !fs.existsSync(filename) ||
        !fs.statSync(filename).isFile()
      )
        return send({ error: 'Not found' }, 404);
      response.writeHead(200, {
        'Content-Type':
          mime[path.extname(filename)] || 'application/octet-stream',
      });
      if (request.method === 'HEAD') response.end();
      else fs.createReadStream(filename).pipe(response);
    } catch (cause) {
      console.error('Request failed:', cause.message);
      if (!response.headersSent)
        send({ error: 'ارتباط با بازی برقرار نشد' }, 503);
      else response.end();
    }
  });
  server.on('close', () => db.close());
  return server;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const server = createNardServer({
    databasePath:
      process.env.DATA_FILE || path.join(root, '.data/rooms.sqlite'),
    allowedOrigins: (
      process.env.ALLOWED_ORIGINS || 'https://alireza1194.github.io'
    )
      .split(',')
      .map((value) => value.trim()),
  });
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () =>
    console.log('Nard Mirz listening on port ' + port),
  );
}
