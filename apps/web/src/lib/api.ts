let token: string | null = null;
let refreshing: Promise<any> | null = null;
export const setToken = (value: string | null) => { token = value; };
export async function refresh() {
  if (!refreshing) refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' }).then(async r => { if (!r.ok) { token = null; throw new Error('SESSION_EXPIRED'); } const d = await r.json(); token = d.accessToken; return d; }).finally(() => { refreshing = null; });
  return refreshing;
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown, retry = true): Promise<T> {
  const r = await fetch('/api' + path, { method, credentials: 'include', headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r.status === 401 && retry && !path.startsWith('/auth/')) {
    try { await refresh(); } catch { window.dispatchEvent(new Event('session-expired')); throw new Error('SESSION_EXPIRED'); }
    return api(path, method, body, false);
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(Array.isArray(data.message) ? 'VALIDATION_ERROR' : data.message || 'REQUEST_FAILED');
  return data;
}
export function csvDownload(filename: string, headers: string[], rows: unknown[][]) {
  const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"','""') + '"'; };
  const blob = new Blob(['\uFEFF' + [headers, ...rows].map(r => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
