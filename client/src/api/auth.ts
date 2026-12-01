import type { CurrentUser } from '@leakguard/shared';
import { API_BASE, ApiError, apiGet, apiPost } from './http';

/** A page of the server, not a fetch target: the browser must navigate to it. */
export const LOGIN_URL = `${API_BASE}/auth/github`;

/** Returns the signed-in user, or null for a guest. Other failures are real errors. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUser | null> {
  try {
    return await apiGet<CurrentUser>('/auth/me', signal);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export function logout(): Promise<void> {
  return apiPost<void>('/auth/logout');
}
