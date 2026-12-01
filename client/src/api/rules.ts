import type {
  AddIgnorePath,
  CustomRuleItem,
  IgnorePathItem,
  RescanResult,
  RuleSettings,
  SaveCustomRule,
} from '@leakguard/shared';
import { apiDelete, apiGet, apiPost, apiPut } from './http';

function installationPath(id: string): string {
  return `/installations/${encodeURIComponent(id)}`;
}

export function fetchRules(installationId: string, signal?: AbortSignal): Promise<RuleSettings> {
  return apiGet(`${installationPath(installationId)}/rules`, signal);
}

export function setBuiltinRule(
  installationId: string,
  ruleId: string,
  enabled: boolean,
): Promise<null> {
  const path = `${installationPath(installationId)}/rules/builtin/${encodeURIComponent(ruleId)}`;
  return apiPut(path, { enabled });
}

/** Creates a rule without an id. */
export function saveCustomRule(
  installationId: string,
  id: string | null,
  rule: SaveCustomRule,
): Promise<CustomRuleItem> {
  const path = `${installationPath(installationId)}/custom-rules`;
  return id === null ? apiPost(path, rule) : apiPut(`${path}/${encodeURIComponent(id)}`, rule);
}

export function deleteCustomRule(installationId: string, id: string): Promise<void> {
  return apiDelete(`${installationPath(installationId)}/custom-rules/${encodeURIComponent(id)}`);
}

export function addIgnorePath(
  installationId: string,
  path: AddIgnorePath,
): Promise<IgnorePathItem> {
  return apiPost(`${installationPath(installationId)}/ignore-paths`, path);
}

export function deleteIgnorePath(installationId: string, id: string): Promise<void> {
  return apiDelete(`${installationPath(installationId)}/ignore-paths/${encodeURIComponent(id)}`);
}

export function startRescans(installationId: string): Promise<RescanResult> {
  return apiPost(`${installationPath(installationId)}/rescans`);
}
