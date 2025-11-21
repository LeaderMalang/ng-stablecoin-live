// lib/withToast.ts
import toast from 'react-hot-toast';
import { Connection, SendTransactionError } from '@solana/web3.js';
import { normalizeAnchorError } from './errors';

export async function withToast<T>(
  label: string,
  fn: () => Promise<T>,
  opts?: { connection?: Connection }
): Promise<T | undefined> {
  const id = toast.loading(`${label}...`);
  try {
    const res = await fn();
    toast.success(`${label} done`, { id });
    return res;
  } catch (e: any) {
    let msg = normalizeAnchorError(e);

    // Try to pull on-chain logs (Anchor/web3 SendTransactionError)
    if (opts?.connection && typeof (e as SendTransactionError)?.getLogs === 'function') {
      try {
        const logs = await (e as SendTransactionError).getLogs(opts.connection);
        if (logs && logs.length) {
          const first = logs.slice(-10).join('\n'); // last few lines are most useful
          msg = `${msg}\n\nLogs:\n${first}`;
        }
      } catch {
        // ignore if fetching logs fails
      }
    }

    // Friendly hint for the common duplicate submission error
    if (/already been processed/i.test(String(e?.message || e))) {
      msg = 'This transaction was already processed. Please wait a moment and try again (avoid double-clicks).';
    }

    toast.error(msg, { id });
  }
}
