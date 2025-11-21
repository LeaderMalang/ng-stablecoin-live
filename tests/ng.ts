import * as anchor from "@coral-xyz/anchor";
import BN from "bn.js";
import assert from "assert";
import * as web3 from "@solana/web3.js";
import type { NgPrice } from "../target/types/ng_price";
describe("NG Price Feed", () => {
  // Configure the client to use the local cluster
  anchor.setProvider(anchor.AnchorProvider.env());

  const program = anchor.workspace.NgPrice as anchor.Program<NgPrice>;
  

  it("Initialize + Set Price", async () => {
    // Derive PDA for feed account (same seeds as program)
    const [feedPda] = await web3.PublicKey.findProgramAddress(
      [Buffer.from("ng_feed")],
      program.programId
    );

    console.log("Feed PDA:", feedPda.toBase58());

    // 1) Initialize the feed (only once)
    const decimals = 6;
    const minUpdate = 60;     // 60 seconds
    const maxChange = 500;    // 5% max price move allowed

    // const initTx = await program.methods
    //   .initFeed(decimals, minUpdate, maxChange)
    //   .accounts({
    //     feed: feedPda,
    //     authority: program.provider.publicKey,
    //     payer: program.provider.publicKey,
    //     systemProgram: web3.SystemProgram.programId,
    //   })
    //   .rpc();

    // console.log(`Init Tx: ${initTx}`);

    // 2) Now set a price
    const nowTs = Math.floor(Date.now() / 1000);
    const price = new BN(26000000); // $25.000000 per MMBtu (example, 6 decimals)
    const conf = 15;                // 0.15% confidence
    const ema = new BN(26000000);   // same as price for first push

    const priceTx = await program.methods
      .setPrice(new BN(nowTs), price, conf, ema)
      .accounts({
        feed: feedPda,
        authority: program.provider.publicKey,
      })
      .rpc();

    console.log(`SetPrice Tx: ${priceTx}`);

    // Wait for finalization
    await program.provider.connection.confirmTransaction(priceTx);

    // Fetch and read back the account
    const feedState = await program.account.priceFeed.fetch(feedPda);

    console.log("On-chain PriceFeed =", {
      price: feedState.price.toString(),
      decimals: feedState.decimals,
      lastUpdate: feedState.lastUpdateUnix.toString(),
      confBps: feedState.confBps,
      ema: feedState.ema.toString(),
      bump: feedState.bump,
    });

    // Assertions
    assert(feedState.price.eq(price));
    assert(feedState.decimals === decimals);
    assert(feedState.lastUpdateUnix.eq(new BN(nowTs)));
  });
});
