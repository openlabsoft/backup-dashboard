// Only what was sent as text.
export const wordsOf = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter((one): one is [string, string] => typeof one[1] === "string"));
