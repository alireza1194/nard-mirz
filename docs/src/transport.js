export async function callRpc(input) {
  const base = globalThis.NARD_CONFIG?.apiUrl;
  if (!base) throw new Error('سرور بازی هنوز آماده نشده است.');
  const url = base.replace(/\/$/, '') + '/api/rpc';
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'ارتباط با بازی برقرار نشد.');
  return data;
}
