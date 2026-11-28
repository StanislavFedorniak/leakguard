export const PASSWORD_MIN_LENGTH = 12;
export const TOKEN_EXPIRY = '15minutes';
export const RESET_TOKEN_TTL = 'PT30M';
export const PASSWORD_PATTERN = /^(?=.*[A-Z])(?=.*\d).{12,}$/;
export const passwordField = 'currentPassword';
export const secretManagerPath = 'projects/shop/secrets/api';
export const refreshTokenCookie = 'refresh_token';

export function validatePassword(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH && PASSWORD_PATTERN.test(password);
}
