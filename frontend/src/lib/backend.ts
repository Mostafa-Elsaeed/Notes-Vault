import type { AuthOptions } from "./api";

/** Where the web server reaches the API. Browsers never do: they ask the web server, which passes /api on. */
export const backendUrl = process.env.BACKEND_URL ?? "http://localhost:5213";

/** For pages that are made on the server. null when the API does not answer. */
export async function readOptions(): Promise<AuthOptions | null> {
  try {
    const answer = await fetch(`${backendUrl}/api/auth/options`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    return answer.ok ? ((await answer.json()) as AuthOptions) : null;
  } catch {
    return null;
  }
}
