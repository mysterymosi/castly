type TokenSource = () => Promise<string | null>

let source: TokenSource = async () => null

/**
 * Where API calls get their access token. `session.ts` registers itself here, so the API client
 * can ask for a live token without importing the session (which itself calls the API).
 */
export function setTokenSource(next: TokenSource) {
  source = next
}

export function getRequestToken() {
  return source()
}
