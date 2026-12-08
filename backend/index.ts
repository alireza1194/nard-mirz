import { createHash } from 'node:crypto';
import { router, json, error, db, isAppDatabaseError } from '@appdeploy/sdk';
import { api as gameApi } from './core.js';

const ROOMS = 'nard_rooms';
const RECEIPTS = 'nard_mutations';
const routes = new Set(['create', 'join', 'state', 'action', 'rematch']);
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
type Room = { id: string; state: string; version: number; created_at: number };
type Receipt = {
  id: string;
  room: string;
  actor: string;
  payload: string;
  kind: string;
};
type RpcInput = {
  route: string;
  token: string;
  payload?: Record<string, unknown>;
  requestId?: string;
};

function cors(response: ReturnType<typeof json>) {
  return {
    ...response,
    headers: {
      ...response.headers,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    },
  };
}

async function catalogs() {
  await db.tx.add(ROOMS, [
    { id: 'catalog', state: '{}', version: -1, created_at: 0 },
  ]);
  await db.tx.add(RECEIPTS, [
    { id: 'catalog', room: '', actor: '', payload: '', kind: 'catalog' },
  ]);
}

async function receipt(requestId: string) {
  const [record] = await db.get<Receipt>(RECEIPTS, [requestId], {
    consistent: true,
  });
  return record;
}

function gameRequest(
  route: string,
  token: string,
  payload: Record<string, unknown>,
) {
  const read = route === 'state';
  const url = new URL('https://nard-backend.invalid/api/' + route);
  if (read) url.searchParams.set('code', String(payload.code || ''));
  return new Request(url, {
    method: read ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    ...(read ? {} : { body: JSON.stringify(payload) }),
  });
}

function database(requestId: string, actor: string, payload: string) {
  return {
    prepare(sql: string) {
      return {
        bind(...values: (string | number)[]) {
          return {
            async first() {
              const code = String(values[0]);
              const [room] = await db.get<Room>(ROOMS, [code], {
                consistent: true,
              });
              return room ? { state: room.state, version: room.version } : null;
            },
            async run() {
              const inserting = sql.startsWith('INSERT INTO rooms');
              const code = String(values[inserting ? 0 : 1]);
              const state = String(values[inserting ? 1 : 0]);
              const version = inserting ? 0 : Number(values[2]) + 1;
              const mutation: Receipt = {
                id: requestId,
                room: code,
                actor,
                payload,
                kind: inserting ? 'create' : 'update',
              };
              const roomWrite = inserting
                ? db.tx.add(ROOMS, [
                    { id: code, state, version, created_at: Number(values[2]) },
                  ])
                : db.tx.update(
                    ROOMS,
                    [
                      {
                        id: code,
                        record: { state, version },
                        if: { version: version - 1 },
                      },
                    ],
                    { patch: true },
                  );
              const mutationWrite = db.tx.add(RECEIPTS, [mutation]);
              try {
                await db.transact([roomWrite, mutationWrite]);
                return { meta: { changes: 1 } };
              } catch (cause: unknown) {
                if (isAppDatabaseError(cause)) {
                  if (cause.code === 'AppDatabaseDuplicateId') {
                    const previous = await receipt(requestId);
                    if (previous) throw cause;
                    if (inserting) throw new Error('ROOM_CODE_COLLISION');
                  }
                  if (
                    cause.code === 'AppDatabaseConditionFailed' ||
                    cause.code === 'AppDatabaseConflict'
                  ) {
                    return { meta: { changes: 0 } };
                  }
                }
                throw cause;
              }
            },
          };
        },
      };
    },
  };
}

async function currentRoom(code: string, token: string) {
  const response = await gameApi(gameRequest('state', token, { code }), {
    DB: database(crypto.randomUUID(), digest(token), 'state:' + code),
  });
  return cors(json(await response.json(), response.status));
}

export const handler = router({
  'GET /api/_healthcheck': [async () => cors(json({ message: 'Success' }))],
  'OPTIONS /api/rpc': [async () => cors(json({}, 204))],
  'POST /api/rpc': [
    async ({ body }) => {
      const input = body as RpcInput;
      if (
        !input ||
        !routes.has(input.route) ||
        !/^[a-f0-9-]{36}$/.test(input.token || '')
      ) {
        return cors(error('درخواست معتبر نیست', 400));
      }
      const payload = input.payload || {};
      const writing = input.route !== 'state';
      const requestId = input.requestId || '';
      if (writing && !/^[a-f0-9-]{36}$/.test(requestId))
        return cors(error('شناسه درخواست معتبر نیست', 400));
      const actor = digest(input.token);
      const fingerprint = digest(
        JSON.stringify({ route: input.route, payload }),
      );
      async function replay() {
        if (!writing) return null;
        const previous = await receipt(requestId);
        if (!previous) return null;
        if (previous.actor !== actor || previous.payload !== fingerprint)
          return cors(error('این شناسه درخواست قبلاً استفاده شده است', 409));
        return currentRoom(previous.room, input.token);
      }
      try {
        if (writing) {
          await catalogs();
          const previous = await replay();
          if (previous) return previous;
        }
        const response = await gameApi(
          gameRequest(input.route, input.token, payload),
          {
            DB: database(requestId || crypto.randomUUID(), actor, fingerprint),
          },
        );
        return cors(json(await response.json(), response.status));
      } catch (cause: unknown) {
        if (isAppDatabaseError(cause)) {
          if (
            cause.code === 'AppDatabaseUnknownOutcome' ||
            cause.code === 'AppDatabaseDuplicateId'
          ) {
            try {
              const previous = await replay();
              if (previous) return previous;
            } catch {
              /* Keep unresolved outcomes explicit. */
            }
          }
          return cors(
            error(
              cause.code === 'AppDatabaseQuotaExceeded'
                ? 'ظرفیت سرور موقتاً تکمیل است؛ کمی بعد تلاش کنید.'
                : 'ارتباط با سرور کامل نشد؛ وضعیت میز را دوباره دریافت کنید.',
              cause.statusCode === 429 ? 429 : 503,
            ),
          );
        }
        console.error(
          'Game request failed',
          cause instanceof Error ? cause.message : 'Unknown error',
        );
        return cors(error('ارتباط با بازی برقرار نشد؛ دوباره تلاش کنید.', 503));
      }
    },
  ],
});
