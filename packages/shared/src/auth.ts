/** Response contract of `GET /api/v1/auth/me`. */
export interface CurrentUser {
  id: string;
  login: string;
  avatarUrl: string | null;
}

/**
 * Reasons of a failed sign-in, passed to the login page as `?error=`. A fixed list:
 * texts from GitHub or exceptions never reach the URL.
 */
export const LOGIN_ERRORS = [
  'access_denied',
  'invalid_state',
  'github_error',
  'unavailable',
] as const;

export type LoginError = (typeof LOGIN_ERRORS)[number];
