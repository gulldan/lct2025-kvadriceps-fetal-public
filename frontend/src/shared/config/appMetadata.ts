const FALLBACK_VERSION = "0.0.1";
const FALLBACK_COMMIT = "development";

type EnvRecord = Record<string, string | undefined>;

type ImportMetaWithEnv = ImportMeta & { env?: EnvRecord };

type MaybeProcess = typeof process & { env?: EnvRecord };

function readEnv(key: string): string | undefined {
  const meta = typeof import.meta !== "undefined" ? (import.meta as ImportMetaWithEnv) : undefined;
  const metaValue = meta?.env?.[key];
  if (metaValue && metaValue.length > 0) {
    return metaValue;
  }
  const proc = typeof process !== "undefined" ? (process as MaybeProcess) : undefined;
  const procValue = proc?.env?.[key];
  if (procValue && procValue.length > 0) {
    return procValue;
  }
  return undefined;
}

function resolveEnvValue(keys: string[], fallback: string): string {
  for (const key of keys) {
    const value = readEnv(key);
    if (value) {
      return value;
    }
  }
  return fallback;
}

export const APP_VERSION = resolveEnvValue(["VITE_APP_VERSION", "APP_VERSION"], FALLBACK_VERSION);
export const APP_COMMIT_HASH = resolveEnvValue(["VITE_APP_COMMIT", "APP_COMMIT"], FALLBACK_COMMIT);
