const TOKEN_KEY = 'ac_auth_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = typeof err?.error === 'string' ? err.error : '';
    const friendly = message && !/(\bHTTP\s*\d+|\b500\b|\b502\b|\b503\b|\.ts\b|\.tsx\b|\.js\b|line\s+\d+|stack|exception|undefined|null)/i.test(message)
      ? message
      : res.status === 401 ? 'Please sign in again to continue.'
      : res.status === 403 ? 'You do not have permission to do that.'
      : res.status === 404 ? 'We could not find what you were looking for.'
      : 'Something went wrong. Please try again.';
    throw new Error(friendly);
  }

  return res.json() as Promise<T>;
}

export async function uploadFile(file: File): Promise<{ url: string; mimeType: string; size: number; originalName: string }> {
  const formData = new FormData();
  formData.append('file', file);
  return apiFetch('/api/upload', { method: 'POST', body: formData });
}
