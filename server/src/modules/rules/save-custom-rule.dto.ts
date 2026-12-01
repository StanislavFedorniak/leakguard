import {
  CREDENTIAL_CLASSES,
  type CredentialClass,
  CUSTOM_RULE_KEYWORD_MAX_LENGTH,
  CUSTOM_RULE_KEYWORD_MIN_LENGTH,
  CUSTOM_RULE_NAME_MAX_LENGTH,
  MAX_CUSTOM_RULE_KEYWORDS,
  type SaveCustomRule,
} from '@leakguard/shared';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { NO_CONTROL_CHARACTERS } from './no-control-characters.js';

/** Anything but strings is left as it is and refused by the validator. */
function normalize(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeKeyword(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class SaveCustomRuleDto implements SaveCustomRule {
  @Transform(({ value }: { value: unknown }) => normalize(value))
  @IsString()
  @Length(1, CUSTOM_RULE_NAME_MAX_LENGTH)
  @Matches(NO_CONTROL_CHARACTERS)
  name: string;

  /** Checked by `compileCustomRule`. Spaces matter, so nothing is trimmed. */
  @IsString()
  // PostgreSQL refuses a NUL character with an error.
  @Matches(/^[^\0]*$/, { message: 'pattern must not contain NUL characters' })
  pattern: string;

  @IsBoolean()
  caseInsensitive: boolean;

  @IsNumber()
  @Min(0)
  @Max(1)
  confidence: number;

  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map(normalizeKeyword) : value,
  )
  @IsArray()
  @ArrayMaxSize(MAX_CUSTOM_RULE_KEYWORDS)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(CUSTOM_RULE_KEYWORD_MIN_LENGTH, CUSTOM_RULE_KEYWORD_MAX_LENGTH, { each: true })
  @Matches(NO_CONTROL_CHARACTERS, { each: true })
  keywords: string[];

  @IsIn(CREDENTIAL_CLASSES)
  credentialClass: CredentialClass;

  @IsBoolean()
  enabled: boolean;
}
