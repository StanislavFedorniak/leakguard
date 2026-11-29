export class LoginDto {
  @IsString({ message: 'password must be a string' })
  @MinLength(8)
  readonly password: string;

  @IsOptional()
  readonly captchaToken?: string | undefined;

  static readonly tokenPattern = /^[A-Za-z0-9_-]{20,64}$/;
}

export const AUTH_TOKEN_COOKIE = 'shop_refresh';
export const INVALID_PASSWORD = 'auth.errors.invalidPassword';
