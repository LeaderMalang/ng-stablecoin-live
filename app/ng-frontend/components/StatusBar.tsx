'use client';

import { useEffect, useMemo, useState } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { Program } from '@coral-xyz/anchor';
import { findConfigPda, findFeedPda } from '@/lib/pdas';

type Props = {
  program: Program;
  connection: Connection;
};

type ConfigAcc = {
  paused: boolean;
  stalenessLimit: bigint | number; // i64
  emergencyStop: boolean;
  // other fields not used here…
};
type FeedAcc = {
  price: bigint | number; // microUSD/MMBtu
  decimals: number;
  lastUpdateUnix: bigint | number;
  confBps: number;
  ema: bigint | number;
};

export default function StatusBar({ program, connection }: Props) {
  const [config, setConfig] = useState<ConfigAcc | null>(null);
  const [feed, setFeed] = useState<FeedAcc | null>(null);
  const [now, setNow] = useState<number>(() => Math.floor(Date.now() / 1000));

  // helpers
  const toNum = (v: any) => (typeof v === 'bigint' ? Number(v) : Number(v));
  const fmtUsd = (micro: number) => (micro > 0 ? `$${(micro / 1_000_000).toFixed(6)}` : '—');
  const ageSec = (ts?: number) => (ts ? Math.max(0, now - ts) : 0);
  const stale = () => {
    if (!config || !feed) return false;
    return ageSec(toNum(feed.lastUpdateUnix)) > toNum(config.stalenessLimit);
  };

  // fetch once and on interval
  useEffect(() => {
    let unsubFeed: number | undefined;
    let interval: NodeJS.Timeout | undefined;

    const loadAll = async () => {
      try {
        const cfgPda = await findConfigPda(program.programId);
        const fdPda = await findFeedPda(program.programId);
        const cfg = await (program.account as any).config.fetchNullable(cfgPda);
        const fd = await (program.account as any).priceFeed.fetchNullable(fdPda);
        if (cfg) setConfig({
          paused: cfg.paused,
          stalenessLimit: cfg.stalenessLimit,
          emergencyStop: cfg.emergencyStop,
        });
        if (fd) setFeed({
          price: fd.price,
          decimals: fd.decimals,
          lastUpdateUnix: fd.lastUpdateUnix,
          confBps: fd.confBps,
          ema: fd.ema,
        });
      } catch {
        // ignore (e.g., before init)
      }
    };

    loadAll();

    // subscribe to feed account changes (cheap, small account)
    (async () => {
      try {
        const fdPda = await findFeedPda(program.programId);
        unsubFeed = connection.onAccountChange(fdPda, () => loadAll(), 'confirmed');
      } catch {
        console.log('Failed to subscribe to feed account changes');
      }
    })();

    // tickers
    interval = setInterval(() => {
      setNow(Math.floor(Date.now() / 1000));
      // light poll to catch config flips
      loadAll();
    }, 5000);

    return () => {
      if (unsubFeed !== undefined) connection.removeAccountChangeListener(unsubFeed);
      if (interval) clearInterval(interval);
    };
  }, [connection, program]);

  // UI chips
  const Chip = ({ color, text }: { color: string; text: string }) => (
    <span
      className={`px-2 py-1 text-xs rounded-full ${color}`}
      style={{ lineHeight: 1.2 }}
    >
      {text}
    </span>
  );

  const paused = config?.paused ? (
    <Chip color="bg-yellow-100 text-yellow-800 border border-yellow-300" text="Paused" />
  ) : (
    <Chip color="bg-green-100 text-green-800 border border-green-300" text="Active" />
  );

  const emergency = config?.emergencyStop ? (
    <Chip color="bg-red-100 text-red-800 border border-red-300" text="Emergency: ON" />
  ) : (
    <Chip color="bg-green-100 text-green-800 border border-green-300" text="Emergency: OFF" />
  );

  const price = feed ? fmtUsd(toNum(feed.price)) : '—';
  const conf = feed ? `${feed.confBps ?? 0} bps` : '—';
  const lastTs = feed ? toNum(feed.lastUpdateUnix) : 0;
  const lastAge = feed ? `${ageSec(lastTs)}s ago` : '—';
  const staleChip = feed && config ? (
    stale() ? (
      <Chip color="bg-rose-100 text-rose-800 border border-rose-300" text="STALE" />
    ) : (
      <Chip color="bg-blue-100 text-blue-800 border border-blue-300" text="Fresh" />
    )
  ) : (
    <Chip color="bg-gray-100 text-gray-700 border border-gray-300" text="—" />
  );

  return (
    <div className="bg-white/10 backdrop-blur-lg border border-white/20 p-6 rounded-2xl shadow-lg hover:shadow-xl transition mt-4 mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-purple-300">Status:</span>
        {paused}
        {emergency}
        {staleChip}
        <span className="mx-2 h-4 w-px bg-gray-300" />
        <span className="text-sm text-purple-300">Price:</span>
        <span className="font-mono text-sm">{price}</span>
        <span className="text-xs text-purple-300">conf {conf}</span>
        <span className="mx-2 h-4 w-px text-purple-300" />
        <span className="text-sm text-purple-300">Last Update:</span>
        <span className="font-mono text-sm">{lastAge}</span>
      </div>
    </div>
  );
}
