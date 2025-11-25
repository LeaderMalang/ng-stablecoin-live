// lib/quote.ts

export type Side = "buy" | "sell";

export interface NgQuote {
  stableNoFee: number;   // USD (human)
  fee: number;           // USD (human)
  totalIn: number;       // for buy: pay this, for sell: this is notional
  stableToUser: number;  // what user actually receives/pays in USDC
}

export function quoteStableFromNgUi(params: {
  ngAmountHuman: number;
  priceMicroUsd: number;   // i64 from feed
  spreadBps: number;       // u16 from config
  feeBps: number;          // u16 from config
  side: Side;
}): NgQuote | null {
  const { ngAmountHuman, priceMicroUsd, spreadBps, feeBps, side } = params;

  if (!ngAmountHuman || ngAmountHuman <= 0) return null;
  if (!priceMicroUsd || priceMicroUsd <= 0) return null;

  // oracle price in plain USD
  const oraclePriceUsd = priceMicroUsd / 1_000_000; // microUSD -> USD

  // spread
  const spreadFactor =
    side === "buy"
      ? 1 + spreadBps / 10_000
      : 1 - spreadBps / 10_000;

  const effectivePriceUsd = oraclePriceUsd * spreadFactor;

  // notional (no fee yet)
  const notionalUsd = ngAmountHuman * effectivePriceUsd;

  // protocol fee on notional
  const feeUsd = notionalUsd * (feeBps / 10_000);

  if (side === "buy") {
    // user pays notional + fee, gets NG
    const totalPay = notionalUsd + feeUsd;
    return {
      stableNoFee: notionalUsd,
      fee: feeUsd,
      totalIn: totalPay,
      stableToUser: totalPay, // this is how much user pays
    };
  } else {
    // user gets notional, fee stays in treasury
    return {
      stableNoFee: notionalUsd,
      fee: feeUsd,
      totalIn: notionalUsd,    // not that important for sell
      stableToUser: notionalUsd, // what user receives
    };
  }
}
