import { auth } from './firebase';

const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1';

export async function apiFetch(path: string, init: RequestInit = {}) {
  const token = await auth?.currentUser?.getIdToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  });
}

export async function healthCheck() {
  try { return (await fetch(`${baseUrl}/health`)).ok; } catch { return false; }
}
