/**
 * Local token estimates. Used for budgeting and context trimming only; requests above a threshold are measured with
 * the provider's count_tokens endpoint by the gateway. The default ratio is conservative for current tokenizers.
 */
export const DEFAULT_CHARS_PER_TOKEN = 3.2;

export function estimateTokens(text: string, charsPerToken = DEFAULT_CHARS_PER_TOKEN): number {
  if (!text) return 0;
  return Math.ceil(text.length / charsPerToken);
}

/** Trim text so its estimate fits a token budget, preferring to cut at a line boundary. */
export function trimToTokens(text: string, maxTokens: number, charsPerToken = DEFAULT_CHARS_PER_TOKEN): string {
  const maxChars = Math.floor(maxTokens * charsPerToken);
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const nl = cut.lastIndexOf('\n');
  return (nl > maxChars * 0.6 ? cut.slice(0, nl) : cut).trimEnd() + '\n…';
}
