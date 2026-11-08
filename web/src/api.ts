export type User = {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'STAFF';
  mustChangePassword: boolean;
};

export type RestaurantTable = {
  id: number;
  number: number;
  capacity: 4 | 6;
  seatsPerSide: number;
  active: boolean;
  locked: boolean;
  lockReason: string | null;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'REQUEST_FAILED');
  return data as T;
}

export const api = {
  me: () => request<{ user: User }>('GET', '/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: User }>('POST', '/auth/login', { email, password }),
  logout: () => request<{ ok: true }>('POST', '/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/auth/change-password', { currentPassword, newPassword }),
  tables: () => request<{ tables: RestaurantTable[] }>('GET', '/tables'),
};
