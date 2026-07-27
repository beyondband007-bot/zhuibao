/**
 * Safe client-visible marker meaning the real credential is configured on the server.
 * This value is not a secret. API routes replace it with the matching runtime env value.
 */
export const SERVER_CONFIG_REF = "__clipforge_server_config__";

export function isServerConfigRef(value?: string): boolean {
  return value === SERVER_CONFIG_REF;
}
