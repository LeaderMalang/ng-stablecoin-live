// lib/errors.ts
export function normalizeAnchorError(err: unknown): string {
  const raw = String((err as any)?.message || err);

  const table: Record<string, string> = {
    Unauthorized: 'Unauthorized: connect the correct admin/authority wallet.',
    Paused: 'Action blocked: protocol is paused.',
    EmergencyStopped: 'Action blocked: Emergency Stop is active.',
    StalePrice: 'Price is stale. Update the feed or increase staleness_limit.',
    WrongMint: 'Wrong mint provided.',
    Slippage: 'Slippage condition failed.',
    BadFeedAccount: 'Bad feed account provided.',
    WrongProgram: 'Wrong token program for this mint.',
  };

  for (const key of Object.keys(table)) {
    if (raw.includes(key)) return table[key];
  }

  if (/already been processed/i.test(raw)) {
    return 'Transaction already processed (likely double-submit). Try again after a moment.';
  }
  if (raw.includes('Blockhash not found')) return 'Network: blockhash expired. Try again.';
  if (raw.includes('Transaction was not confirmed')) return 'Transaction not confirmed. Try again.';

  return raw.replace(/^Error:\s*/, '').slice(0, 300);
}
