/**
 * Extra spellings that the normaliser cannot derive on its own: raw source name -> catalog name.
 * Add entries here when `model-upgrade refresh` reports an unmatched name that is really a known model.
 */
export const ALIASES: Record<string, string> = {
  'Claude 5.5 Opus (Low)': 'Claude Opus 5.5 · low',
  'Qwen 4 Max': 'Qwen4 Max',
  'MiniMax M4 (max)': 'MiniMax-M4 · max',
};
