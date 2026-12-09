import * as SecureStore from 'expo-secure-store';

export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api/v1';
const TOKENS_KEY = 'snap-and-split.tokens';

type AuthTokens = { accessToken: string; refreshToken: string };

export async function saveTokens(tokens: AuthTokens) {
  await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
}

export async function readTokens(): Promise<AuthTokens | null> {
  const raw = await SecureStore.getItemAsync(TOKENS_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as AuthTokens; } catch { return null; }
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync(TOKENS_KEY);
}

async function authorizedFetch(path: string, options: RequestInit, isRetry = false) {
  const tokens = await readTokens();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
      ...options.headers,
    },
  });
  if (response.status === 401 && !isRetry && !path.startsWith('/auth/')) {
    if (!tokens?.refreshToken) {
      await clearTokens();
      return response;
    }
    const refreshed = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    if (!refreshed.ok) {
      await clearTokens();
      return response;
    }
    const next = await refreshed.json();
    await saveTokens(next);
    return authorizedFetch(path, options, true);
  }
  return response;
}

export async function api(path: string, options: RequestInit = {}) {
  const response = await authorizedFetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.message || `Request failed (${response.status})`);
  return data;
}

export async function upload(path: string, form: FormData, idempotencyKey?: string) {
  const headers: Record<string, string> = {};
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const response = await authorizedFetch(path, { method: 'POST', body: form, headers });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.message || `Request failed (${response.status})`);
  return data;
}
