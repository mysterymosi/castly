/** `%` and `_` in a search are literal characters, not wildcards. */
export const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)
