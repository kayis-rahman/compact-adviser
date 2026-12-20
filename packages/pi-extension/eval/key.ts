import { typesafeEndpoint } from "../src/judge.ts";

/** Read TYPESAFE_API_KEY from the environment only. Never pass it as argv. */
export function typesafeKeyFromEnv(): string {
  const key = process.env.TYPESAFE_API_KEY?.trim();
  if (!key) {
    console.error("TYPESAFE_API_KEY is missing from the environment (do not pass it as argv)");
    process.exit(1);
  }
  return key;
}

/**
 * The judge endpoint from TYPESAFE_BASE and TYPESAFE_PATH, resolved exactly as the shipped
 * extension does, so a proxy setup is evaluated rather than the default host. Invalid
 * configuration stops the run before any request.
 */
export function typesafeEndpointFromEnv(): string {
  const endpoint = typesafeEndpoint(process.env.TYPESAFE_BASE, process.env.TYPESAFE_PATH);
  if (!endpoint) {
    console.error("TYPESAFE_BASE or TYPESAFE_PATH is invalid; no request was sent");
    process.exit(1);
  }
  return endpoint;
}
