import { execFileSync } from "node:child_process";
import { MAX_SAVED_API_KEY_LENGTH } from "./config.ts";
import { typesafeEndpoint } from "./judge.ts";

export interface KeychainItem {
  service: string;
  account?: string;
}

export type KeychainReader = (service: string, account?: string) => string | undefined;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function isKeychainOptIn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TYPESAFE_KEYCHAIN_SERVICE !== undefined || env.TYPESAFE_KEYCHAIN_ACCOUNT !== undefined;
}

export function parseKeychainConfig(
  env: NodeJS.ProcessEnv = process.env,
): KeychainItem | undefined {
  const service = env.TYPESAFE_KEYCHAIN_SERVICE?.trim() ?? "";
  if (!service || hasControlChars(service)) return undefined;
  if (env.TYPESAFE_KEYCHAIN_ACCOUNT !== undefined) {
    const account = env.TYPESAFE_KEYCHAIN_ACCOUNT.trim();
    if (!account || hasControlChars(account)) return undefined;
    return { service, account };
  }
  return { service };
}

export function parseKeychainSecret(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value || value.length > MAX_SAVED_API_KEY_LENGTH || hasControlChars(value)) {
    return undefined;
  }
  return value;
}

export function readMacosKeychain(
  service: string,
  account?: string,
  exec: typeof execFileSync = execFileSync,
): string | undefined {
  if (exec === execFileSync && process.platform !== "darwin") return undefined;
  const args = ["find-generic-password", "-s", service];
  if (account !== undefined) args.push("-a", account);
  args.push("-w");
  try {
    const out = exec("/usr/bin/security", args, {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return parseKeychainSecret(out);
  } catch {
    return undefined;
  }
}

export function resolveTypesafeEndpoint(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!isKeychainOptIn(env)) {
    return typesafeEndpoint(env.TYPESAFE_BASE, env.TYPESAFE_PATH);
  }
  const base = env.TYPESAFE_BASE?.trim() ?? "";
  const path = env.TYPESAFE_PATH?.trim() ?? "";
  if (!base || !path) return undefined;
  const endpoint = typesafeEndpoint(base, path);
  if (endpoint === undefined || !endpoint.startsWith("https://")) return undefined;
  return endpoint;
}
