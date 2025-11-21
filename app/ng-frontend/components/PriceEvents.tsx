'use client';

import { useEffect, useState } from 'react';
import type { Program } from '@coral-xyz/anchor';

type Props = { program: Program };

type PriceSetEvt = {
  authority: string;
  now_unix: number;
  price_micro_usd: number;
  conf_bps: number;
  ema: number;
  slot?: number;
  signature?: string;
};

const fmtUsd = (micro: number) => `$${(micro / 1_000_000).toFixed(6)}`;
const fmtTime = (s?: number) => (s ? new Date(s * 1000).toLocaleTimeString() : '');

export default function PriceEvents({ program }: Props) {
  const [items, setItems] = useState<PriceSetEvt[]>([]);

  useEffect(() => {
    if (!program) return;
    let subId: number | undefined;

    (async () => {
      // Anchor >=0.29 returns a Promise<number>
      subId = await (program as any).addEventListener(
        'PriceSet',
        (ev: any, slot?: number, sig?: string) => {
            console.log('PriceSet event', ev, slot, sig);
          const item: PriceSetEvt = {
            authority: String(ev.authority),
            now_unix: Number(ev.nowUnix ?? ev.now_unix),
            price_micro_usd: Number(ev.priceMicroUsd ?? ev.price_micro_usd),
            conf_bps: Number(ev.confBps ?? ev.conf_bps),
            ema: Number(ev.ema),
            slot,
            signature: sig,
          };
          setItems(prev => [item, ...prev].slice(0, 50));
        }
      );
      console.log('Subscribed to PriceSet events with id', subId);
    })();

    return () => {
      if (subId !== undefined) (program as any).removeEventListener(subId).catch(() => {});
    };
  }, [program]);

  return (
    <aside className="bg-white/10 backdrop-blur-lg border border-white/20 p-4 rounded-2xl shadow-lg">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-lg font-semibold text-blue-300">Recent Prices</h3>
        {items.length > 0 && (
          <button className="text-xs text-white/80 hover:text-white" onClick={() => setItems([])}>
            Clear
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-white/70">No events yet. Call <em>Set Price</em>.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((e, i) => (
            <li key={i} className="border border-white/10 rounded-lg p-2">
              <div className="flex justify-between text-sm">
                <span className="font-mono">{fmtUsd(e.price_micro_usd)}</span>
                <span className="text-white/60">{fmtTime(e.now_unix)}</span>
              </div>
              <div className="text-xs text-white/70">
                conf {e.conf_bps} bps · ema {fmtUsd(e.ema)}
              </div>
              {e.signature && (
                <div className="text-[10px] mt-1 break-all text-white/50">{e.signature}</div>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
