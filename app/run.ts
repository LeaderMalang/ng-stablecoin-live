import fs from "fs";
import * as anchor from "@coral-xyz/anchor";
import {
    PublicKey, SystemProgram, sendAndConfirmTransaction,
    Transaction,AccountMeta
} from "@solana/web3.js";
import BN from "bn.js";

import {
    getOrCreateAssociatedTokenAccount, getAssociatedTokenAddress,
    createAssociatedTokenAccountInstruction, TOKEN_PROGRAM_ID,createTransferCheckedWithTransferHookInstruction
} from "@solana/spl-token";
// ---- config ----
const RPC_URL = process.env.ANCHOR_PROVIDER_URL ?? "https://api.devnet.solana.com";
const KEYPAIR_PATH = process.env.ANCHOR_WALLET ?? `${process.env.HOME}/.config/solana/id.json`;
const PROGRAM_ID = new PublicKey("7gB7fxhjF9mSRzAPFg4RNRyYoEfjSAxGWk9EkJisqqA9");

// load idl
const idl = JSON.parse(fs.readFileSync("./target/idl/ng_price.json", "utf8"));

// provider
const secret = Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf8")));
const kp = anchor.web3.Keypair.fromSecretKey(secret);
const connection = new anchor.web3.Connection(RPC_URL, "confirmed");
const wallet = new anchor.Wallet(kp);
const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
anchor.setProvider(provider);

// program
const program = new anchor.Program(idl as anchor.Idl, provider);
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
async function programOfMint(connection, mint) {
    const info = await connection.getAccountInfo(mint);
    if (!info) throw new Error(`Mint ${mint.toBase58()} not found`);
    const owner = info.owner.toBase58();
    if (owner === TOKEN_2022_PROGRAM_ID.toBase58()) return TOKEN_2022_PROGRAM_ID;
    if (owner === TOKEN_PROGRAM_ID.toBase58()) return TOKEN_PROGRAM_ID;
    throw new Error(`Mint ${mint.toBase58()} owned by unexpected program: ${owner}`);
}
async function ensureAta({
    connection, payer, mint, owner, allowOwnerOffCurve = false,
}) {
    const tokenProgram = await programOfMint(connection, mint);

    const ata = await getAssociatedTokenAddress(
        mint, owner, allowOwnerOffCurve, tokenProgram
    );

    const ix = createAssociatedTokenAccountInstruction(
        payer.publicKey, ata, owner, mint, tokenProgram
    );

    return { ata, ix, tokenProgram };
}
// demo flow
(async () => {



    // PDAs
    const [feedPda] = await PublicKey.findProgramAddress([Buffer.from("ng_feed")], PROGRAM_ID);
    const [configPda] = await PublicKey.findProgramAddress([Buffer.from("config")], PROGRAM_ID);
    const [authPda] = await PublicKey.findProgramAddress([Buffer.from("auth")], PROGRAM_ID);

    // ---- helpers you must fill with your live addresses ----
    const PEGGED_MINT = new PublicKey("9Tzijt9PE6pqMYda2HKfxt4v6SmfKPcnhz4uvCwda56m");
    //const QUOTE_MINT = new PublicKey("Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr");


    // user ATAs / vaults (pass real ATAs)
    const USER_PEGGED_ATA = await getOrCreateAssociatedTokenAccount(
        connection, wallet.payer, PEGGED_MINT, wallet.publicKey, false, undefined, undefined, TOKEN_2022_PROGRAM_ID
    );

    console.log("USER_PEGGED_ATA:", USER_PEGGED_ATA.address.toBase58());

    const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"); // devnet USDC
    const TREASURY_AUTH_SEED = Buffer.from("treasury_auth");

    // MINT_VAULT (USDC devnet is usually LEGACY TOKEN_PROGRAM_ID)
    // const { ata: MINT_VAULT, ix: ixMint } = await ensureAta({
    //     connection, payer: wallet.payer, mint: QUOTE_MINT, owner: authPda, allowOwnerOffCurve: true
    // });

    // Send both creates in one tx (idempotent if already exists)
    // const tx = new Transaction().add( ixMint);
    // await sendAndConfirmTransaction(connection, tx, [wallet.payer]);


    //console.log("MINT_VAULT:", MINT_VAULT.toBase58());
    async function initTreasury(spreadBps: number, feeBps: number) {
        // PDA that will own the USDC treasury ATA
        const [treasuryAuthPda] = await PublicKey.findProgramAddress(
            [TREASURY_AUTH_SEED],
            PROGRAM_ID
        );

        // Ensure the treasury USDC ATA exists for this PDA owner
        const treasuryUsdcAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            USDC_MINT,
            treasuryAuthPda,
            true,                 // allowOwnerOffCurve (PDA)
            undefined,
            undefined,
            TOKEN_PROGRAM_ID      // USDC uses classic SPL token
        );

        const tx = await program.methods
            .initTreasury(spreadBps, feeBps)
            .accounts({
            config: configPda,
            admin: wallet.publicKey,
            stableMint: USDC_MINT,
            stableTreasury: treasuryUsdcAta.address,
            treasuryAuthority: treasuryAuthPda,
            systemProgram: SystemProgram.programId,
            })
            .rpc();

        console.log("initTreasury tx:", tx);
        console.log("treasuryAuthPda:", treasuryAuthPda.toBase58());
        console.log("stableTreasury USDC ATA:", treasuryUsdcAta.address.toBase58());
        }

    // =========== 1) (one-time) init_feed ===========
    async function initFeed() {
        const tx = await program.methods
            .initFeed(6, 60, 500) // decimals, minUpdateSecs, maxChangeBps
            .accounts({
                feed: feedPda,
                authority: wallet.publicKey,
                payer: wallet.publicKey,
                systemProgram: SystemProgram.programId,
            })
            .rpc();
        console.log("initFeed tx:", tx);
    }

    // =========== 2) push price ===========
    async function setPriceMicroUsd(microUsd: number) {
        const slot = await connection.getSlot("finalized");
        const chainNow = await connection.getBlockTime(slot);
        if (chainNow == null) throw new Error("chain time unavailable");

        //const nowTs = Math.floor(Date.now() / 1000);
        const price = new BN(microUsd); // $25.000000 per MMBtu (example, 6 decimals)
        const conf = 15;                // 0.15% confidence
        const ema = new BN(microUsd);   // same as price for first push

        const tx = await program.methods
            .setPrice(new BN(chainNow), price, conf, ema)
            .accounts({
                feed: feedPda,
                authority: wallet.publicKey,
            })
            .rpc();
        console.log("setPrice tx:", tx);
        await connection.confirmTransaction(tx, "finalized");
    }

    // =========== 3) (one-time) init_config ===========
    async function initConfig(stalenessLimitSecs = 600) {
        const tx = await program.methods
            .initConfig(new BN(stalenessLimitSecs))
            .accounts({
                config: configPda,
                admin: wallet.publicKey,
                mint: PEGGED_MINT,
                //quoteMint: QUOTE_MINT,
                feed: feedPda,
                mintAuthority: authPda,
                //mintVault: MINT_VAULT,
                payer: wallet.publicKey,
                systemProgram: SystemProgram.programId,
            })
            .rpc();
        console.log("initConfig tx:", tx);
    }


    // =========== NEW: set_pause ===========
    async function set_pause(paused: boolean) {
        const txSig = await program.methods
            .setPause(paused)
            .accounts({
                config: configPda,
                admin: wallet.publicKey,
            })
            .rpc();

        await connection.confirmTransaction(txSig, "finalized");
        console.log("set_pause tx:", txSig, "paused:", paused);
    }

    // === emergency_stop(active) ===
    async function emergency_stop(active: boolean) {
    const txSig = await program.methods
        .emergencyStop(active)
        .accounts({
        config: configPda,
        admin: wallet.publicKey,
        })
        .rpc();

    await connection.confirmTransaction(txSig, "finalized");
    console.log("emergency_stop tx:", txSig, "active:", active);
    }

    // =========== NEW: set_params ===========
    async function set_params(stalenessLimitSecs: number) {
        const txSig = await program.methods
            .setParams(new BN(stalenessLimitSecs)) // i64 in program
            .accounts({
                config: configPda,
                admin: wallet.publicKey,
            })
            .rpc();

        await connection.confirmTransaction(txSig, "finalized");
        console.log("set_params tx:", txSig, "stalenessLimitSecs:", stalenessLimitSecs);
    }
    async function set_feed_params(minUpdateSecs: number, maxChangeBps: number) {
        const txSig = await program.methods
            .setFeedParams(new BN(minUpdateSecs), new BN(maxChangeBps)) // i64 in program
            .accounts({
                feed: feedPda,
                authority: wallet.publicKey,
            })
            .rpc();

        await connection.confirmTransaction(txSig, "finalized");
        console.log("set_feed_params tx:", txSig, "minUpdateSecs:", minUpdateSecs, "maxChangeBps:", maxChangeBps);
    }

    // =========== NEW: adminMintNg ===========
    async function adminMintNg(user: PublicKey, amountBaseUnits: number | BN) {
        // Ensure the user has a Token-2022 ATA for PEGGED_MINT
        const userPeggedAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            PEGGED_MINT,
            user,
            false,
            undefined,
            undefined,
            TOKEN_2022_PROGRAM_ID
        );

        
        const amt = BN.isBN(amountBaseUnits) ? amountBaseUnits : new BN(amountBaseUnits);

        const tx = await program.methods
            .adminMintNg(amt, new BN(0)) // min_tokens_out = 0
            .accounts({
                config: configPda,
                mint: PEGGED_MINT,
                userNgAta: userPeggedAta.address,
                feed: feedPda,
                mintAuthority: authPda,
                tokenProgram: TOKEN_2022_PROGRAM_ID,
                admin: wallet.publicKey,
            })
            .rpc();

        await connection.confirmTransaction(tx, "finalized");
        console.log("adminMintNg tx:", tx, "→ user ATA:", userPeggedAta.address.toBase58());
    }

    // =========== NEW: adminBurnNg ===========
    async function adminBurnNg(userOwner: anchor.web3.Keypair, amountBaseUnits: number | BN) {
        // Burn occurs from the user owner’s ATA; user must sign (standard SPL semantics)
        const userPeggedAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            PEGGED_MINT,
            userOwner.publicKey,
            false,
            undefined,
            undefined,
            TOKEN_2022_PROGRAM_ID
        );

        

        const amt = BN.isBN(amountBaseUnits) ? amountBaseUnits : new BN(amountBaseUnits);

        const tx = await program.methods
            .adminBurnNg(amt, new BN(0)) // min_ng_out = 0 (not used for 1:1 peg)
            .accounts({
                config: configPda,
                mint: PEGGED_MINT,
                userNgAta: userPeggedAta.address,
                feed: feedPda,
                tokenProgram: TOKEN_2022_PROGRAM_ID,
                admin: wallet.publicKey,        // policy/admin check
                user: userOwner.publicKey,     // owner of ATA (must sign)
            })
            .signers([userOwner])
            .rpc();

        await connection.confirmTransaction(tx, "finalized");
        console.log("adminBurnNg tx:", tx, "from ATA:", userPeggedAta.address.toBase58());
    }
    async function buyNg(
        ngAmountBaseUnits: number | BN,
        maxStableInBaseUnits: number | BN
        ) {
        const ngAmt = BN.isBN(ngAmountBaseUnits)
            ? ngAmountBaseUnits
            : new BN(ngAmountBaseUnits);

        const maxStable = BN.isBN(maxStableInBaseUnits)
            ? maxStableInBaseUnits
            : new BN(maxStableInBaseUnits);

        // User NG ATA (Token-2022)
        const userNgAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            PEGGED_MINT,
            wallet.publicKey,
            false,
            undefined,
            undefined,
            TOKEN_2022_PROGRAM_ID
        );

        // User USDC ATA (classic)
        const userUsdcAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            USDC_MINT,
            wallet.publicKey,
            false,
            undefined,
            undefined,
            TOKEN_PROGRAM_ID
        );

        // Treasury authority PDA + USDC treasury ATA
        const [treasuryAuthPda] = await PublicKey.findProgramAddress(
            [TREASURY_AUTH_SEED],
            PROGRAM_ID
        );
        const treasuryUsdcAta = await getAssociatedTokenAddress(
            USDC_MINT,
            treasuryAuthPda,
            true,
            TOKEN_PROGRAM_ID
        );

        const tx = await program.methods
            .buyNg(ngAmt, maxStable)
            .accounts({
            config: configPda,
            feed: feedPda,
            mint: PEGGED_MINT,
            userNgAta: userNgAta.address,
            stableMint: USDC_MINT,
            userStableAta: userUsdcAta.address,
            stableTreasury: treasuryUsdcAta,
            mintAuthority: authPda,
            tokenProgram: TOKEN_PROGRAM_ID,
            tokenProgram2022: TOKEN_2022_PROGRAM_ID,
            user: wallet.publicKey,
            })
            .rpc();

        console.log("buyNg tx:", tx);
        console.log("user NG ATA:", userNgAta.address.toBase58());
        console.log("user USDC ATA:", userUsdcAta.address.toBase58());
        }
    async function sellNg(
        ngAmountBaseUnits: number | BN,
        minStableOutBaseUnits: number | BN
        ) {
        const ngAmt = BN.isBN(ngAmountBaseUnits)
            ? ngAmountBaseUnits
            : new BN(ngAmountBaseUnits);

        const minStable = BN.isBN(minStableOutBaseUnits)
            ? minStableOutBaseUnits
            : new BN(minStableOutBaseUnits);

        // User NG ATA (Token-2022)
        const userNgAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            PEGGED_MINT,
            wallet.publicKey,
            false,
            undefined,
            undefined,
            TOKEN_2022_PROGRAM_ID
        );

        // User USDC ATA (classic)
        const userUsdcAta = await getOrCreateAssociatedTokenAccount(
            connection,
            wallet.payer,
            USDC_MINT,
            wallet.publicKey,
            false,
            undefined,
            undefined,
            TOKEN_PROGRAM_ID
        );

        // Treasury authority PDA + USDC treasury ATA
        const [treasuryAuthPda] = await PublicKey.findProgramAddress(
            [TREASURY_AUTH_SEED],
            PROGRAM_ID
        );
        const treasuryUsdcAta = await getAssociatedTokenAddress(
            USDC_MINT,
            treasuryAuthPda,
            true,
            TOKEN_PROGRAM_ID
        );

        const tx = await program.methods
            .sellNg(ngAmt, minStable)
            .accounts({
            config: configPda,
            feed: feedPda,
            mint: PEGGED_MINT,
            userNgAta: userNgAta.address,
            stableMint: USDC_MINT,
            userStableAta: userUsdcAta.address,
            stableTreasury: treasuryUsdcAta,
            treasuryAuthority: treasuryAuthPda,
            tokenProgram: TOKEN_PROGRAM_ID,
            tokenProgram2022: TOKEN_2022_PROGRAM_ID,
            user: wallet.publicKey,
            })
            .rpc();

        console.log("sellNg tx:", tx);
        }


    // async function transferHookTest(fromAta: PublicKey, toAta: PublicKey, amountBigInt: bigint, mintPubkey: PublicKey, owner: PublicKey) {
    //     // Build remaining accounts your hook expects (order must match your `ExecuteHook`)
    //     const userPeggedAta = await getOrCreateAssociatedTokenAccount(
    //         connection,
    //         wallet.payer,
    //         PEGGED_MINT,
    //         fromAta,
    //         false,
    //         undefined,
    //         undefined,
    //         TOKEN_2022_PROGRAM_ID
    //     );
    //     const recPeggedAta = await getOrCreateAssociatedTokenAccount(
    //         connection,
    //         wallet.payer,
    //         PEGGED_MINT,
    //         toAta,
    //         false,
    //         undefined,
    //         undefined,
    //         TOKEN_2022_PROGRAM_ID,
            
    //     );

    //     const ix = await createTransferCheckedWithTransferHookInstruction(
    //         connection,           // v0.4+ signature; if using older, build via lower-level helper
    //         userPeggedAta.address, // source ATA
    //         mintPubkey,
    //         recPeggedAta.address,  // destination ATA
    //         owner,                // owner or delegate who signs
    //         amountBigInt,         // bigint
    //         6,
    //         [],                   // multi-signers if any
    //         "confirmed",    // <- routed to your program's `execute`
    //         TOKEN_2022_PROGRAM_ID,
    //     );

    //     const tx = new Transaction().add(ix);
    //     await sendAndConfirmTransaction(connection, tx, [wallet.payer]);
    // }
    //await initFeed();                  // run once
    await setPriceMicroUsd(10000000);    // $4.60 / MMBtu (6 dp)
    //await initConfig(600);             // run once
    //await initTreasury(50, 0);        // 0.50% spread, 0.10% fee (example)

    //await set_pause(true);              // pause
    //await set_pause(false);             // unpause

    //await set_params(1000);              // change staleness limit
    //await emergency_stop(false);
    // Example user to receive/mint NG
    // buy 1.000000 NG, and allow up to 5 USDC (5_000_000 base units)
    //await buyNg(new BN(1_000_000), new BN(5_000_000));
    // sell 0.500000 NG, require at least 2 USDC out
    //await sellNg(new BN(500_000), new BN(2_000_000));
    const USER_PUBKEY = wallet.publicKey;                 // or any other user
    //await adminMintNg(USER_PUBKEY, new BN(10_000_000));    // if decimals=6 → mints 1.000000 NG

    // Example burn (user must sign)
    const userOwner = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf8")))
    );
    //await adminBurnNg(userOwner, new BN(5_000_000));        // burns 0.500000 NG
    const receAccount=new PublicKey("4sMKeXZcjgFfWFETEN2ju9rAaVD5zwuEGvPRW4mz1k9w");
    //transferHookTest(wallet.publicKey, receAccount, BigInt(1_000_000), PEGGED_MINT, wallet.publicKey); // transfer 1.000000 NG
    const feed = await (program.account as any)["priceFeed"].fetch(feedPda);
    const cfg = await (program.account as any)["config"].fetch(configPda);
    const slot2 = await connection.getSlot("finalized");
    const chainNow2 = await connection.getBlockTime(slot2);

    console.log({
        last_update: Number(feed.lastUpdateUnix),
        staleness_limit: Number(cfg.stalenessLimit),
        chain_now: chainNow2
    });

})();
