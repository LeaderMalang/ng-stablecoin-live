// components/FeedWatcher.tsx
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Program } from '@coral-xyz/anchor';
import type { Connection, AccountInfo } from '@solana/web3.js';
import { findFeedPda } from '@/lib/pdas';

type Props = {
  program: Program;
  connection: Connection;
};

type FeedRow = {
  ts: number;          // lastUpdateUnix
  priceMicro: number;  // i64 microUSD/MMBtu
  emaMicro: number;    // i64
  confBps: number;     // u16
  slot?: number;
};

export default function FeedWatcher({ program, connection }: Props) {
  // ---- helpers copied from StatusBar style
  const toNum = (v: any) => (typeof v === 'bigint' ? Number(v) : Number(v));
  const fmtUsd = (micro: number) => (micro > 0 ? `$${(micro / 1_000_000).toFixed(6)}` : '—');
  const fmtTime = (s: number) => new Date(s * 1000).toLocaleTimeString();

  const [rows, setRows] = useState<FeedRow[]>([]);
  const lastSeenTs = useRef<number>(0);

  const feedPdaPromise = useMemo(() => findFeedPda(program.programId), [program.programId]);

  // Decode exactly like StatusBar (same account name & fields)
  const decodeFeedAccount = (buf: Buffer) => {
    const acc: any = program.coder.accounts.decode('priceFeed', buf);
    return {
      price: toNum(acc.price),
      ema: toNum(acc.ema),
      confBps: toNum(acc.confBps ?? acc.conf_bps),
      lastUpdateUnix: toNum(acc.lastUpdateUnix ?? acc.last_update_unix),
    };
  };

  // Append only when ts increases (keeps StatusBar/FeedWatcher in sync)
  const appendIfNewer = (ts: number, price: number, ema: number, confBps: number, slot?: number) => {
    if (!ts || ts <= lastSeenTs.current) return;
    lastSeenTs.current = ts;
    setRows(prev => ([{ ts, priceMicro: price, emaMicro: ema, confBps, slot }, ...prev]).slice(0, 50));
  };

  useEffect(() => {
    let subId: number | undefined;

    (async () => {
      // Initial backfill (fetch once, same as StatusBar)
    //   try {
    //     const fdPda = await feedPdaPromise;
    //     const ai = await connection.getAccountInfo(fdPda, 'confirmed');
    //     if (ai?.data) {
    //       const f = decodeFeedAccount(ai.data as Buffer);
    //       appendIfNewer(f.lastUpdateUnix, f.price, f.ema, f.confBps);
    //   }
    //   } catch (e) {
    //     console.log('Failed to backfill feed account',e);
    //   }

      // Live subscribe (account change) — append rows
      try {
        const fdPda = await feedPdaPromise;
        subId = connection.onAccountChange(
          fdPda,
          (info: AccountInfo<Buffer>, ctx) => {
            try {
              const f = decodeFeedAccount(info.data as Buffer);
              appendIfNewer(f.lastUpdateUnix, f.price, f.ema, f.confBps, ctx?.slot);
            } catch (e) { console.log('Failed to decode feed account change',e);  }
          },
          'confirmed'
        );
      } catch {
        // ignore
      }
    })();

    return () => {
      if (subId !== undefined) connection.removeAccountChangeListener(subId).catch(() => {});
    };
  }, [connection, feedPdaPromise, program]);

  return (
    <aside className="bg-white/10 backdrop-blur-lg border border-white/20 p-4 rounded-2xl shadow-lg">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-lg font-semibold text-blue-300">Telegram Updates</h3>
        <span className="inline-flex items-center text-xs text-white/70">
          <span className="inline-block w-2 h-2 bg-emerald-400 rounded-full mr-2 animate-pulse" />
          Live
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-white/70">Waiting for updates…</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={`${r.ts}-${r.slot ?? 0}-${i}`} className="border border-white/10 rounded-lg p-2">
              <div className="flex justify-between text-sm">
                <span className="font-mono">{fmtUsd(r.priceMicro)}</span>
                <span className="text-white/60">{fmtTime(r.ts)}</span>
              </div>
              <div className="text-xs text-white/70">
                EMA {fmtUsd(r.emaMicro)} · conf {r.confBps} bps
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
