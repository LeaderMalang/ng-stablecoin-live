use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    Token2022, Mint as IfMint, TokenAccount as IfTokenAccount,
    TransferChecked, Burn, MintTo,
};

// NEW: program IDs to detect mint type
use anchor_spl::token::Token as SplTokenProgram;
use anchor_spl::token::ID as SPL_TOKEN_PROGRAM_ID;

use anchor_spl::token_2022::Token2022 as SplToken2022Program;
use anchor_spl::token_2022::ID as SPL_TOKEN_2022_PROGRAM_ID;



use anchor_spl::token::TokenAccount as SplTokenAccount;
use anchor_spl::token::Mint as SplMint;
use anchor_spl::token::TransferChecked as SplTransferChecked;
use anchor_spl::token::transfer_checked as spl_transfer_checked;


declare_id!("7gB7fxhjF9mSRzAPFg4RNRyYoEfjSAxGWk9EkJisqqA9");

// PDAs
pub const AUTH_SEED: &[u8] = b"auth";
pub const CFG_SEED:  &[u8] = b"config";
pub const TREASURY_AUTH_SEED: &[u8] = b"treasury_auth";
#[event]
pub struct PauseSet {
    pub admin: Pubkey,
    pub paused: bool,
}

#[event]
pub struct ParamsSet {
    pub admin: Pubkey,
    pub staleness_limit: i64,
}

#[event]
pub struct PriceSet {
    pub authority: Pubkey,
    pub now_unix: i64,
    pub price_micro_usd: i64,
    pub conf_bps: u16,
    pub ema: i64,
}

#[event]
pub struct AdminMintedNg {
    pub admin: Pubkey,
    pub user: Pubkey,
    pub mint: Pubkey,
    pub user_ata: Pubkey,
    pub amount_tokens: u64,   // base units (respect mint decimals)
    pub now_unix: i64,
}

#[event]
pub struct AdminBurnedNg {
    pub admin: Pubkey,
    pub user: Pubkey,
    pub mint: Pubkey,
    pub user_ata: Pubkey,
    pub amount_tokens: u64,   // base units (respect mint decimals)
    pub now_unix: i64,
}


#[event]
pub struct EmergencyStopSet {
    pub admin: Pubkey,
    pub active: bool,
}


#[event]
pub struct BuyNgExecuted {
    pub user: Pubkey,
    pub ng_amount: u64,
    pub stable_in: u64,
    pub fee_stable: u64,
    pub total_stable_in: u64,
    pub price_micro_usd: i64,
    pub spread_bps: u16,
    pub fee_bps: u16,
    pub now_unix: i64,
}

#[event]
pub struct SellNgExecuted {
    pub user: Pubkey,
    pub ng_amount: u64,
    pub stable_out: u64,
    pub fee_stable: u64,
    pub price_micro_usd: i64,
    pub spread_bps: u16,
    pub fee_bps: u16,
    pub now_unix: i64,
}

// ---------------------
// Instructions
// ---------------------
#[program]
pub mod ng_price {
    use super::*;
    pub fn init_config(ctx: Context<InitConfig>, staleness_limit: i64) -> Result<()> {
        require!(!ctx.accounts.config.initialized, ErrorCode::AlreadyInitialized);
        let cfg = &mut ctx.accounts.config;
        // pin PDAs deterministically
        let (cfg_pda, _b) = Pubkey::find_program_address(&[CFG_SEED], ctx.program_id);
        require_keys_eq!(cfg_pda, cfg.key(), ErrorCode::Unauthorized);
        cfg.admin  = ctx.accounts.admin.key();
        cfg.mint   = ctx.accounts.mint.key();
        cfg.feed   = ctx.accounts.feed.key();
        cfg.paused = false;
        cfg.staleness_limit = staleness_limit;
        cfg.bump_auth = ctx.bumps.mint_authority;
        cfg.emergency_stop = false; 
        ctx.accounts.config.initialized = true;
        Ok(())
    }

    pub fn init_feed(
        ctx: Context<InitFeed>,
        decimals: u8,
        min_update: u32,
        max_change: u16,
    ) -> Result<()> {
        
        require!(!ctx.accounts.feed.initialized, ErrorCode::AlreadyInitialized);
        let feed = &mut ctx.accounts.feed;

        let (feed_pda, _b) = Pubkey::find_program_address(&[b"ng_feed"], ctx.program_id);
        require_keys_eq!(feed_pda, feed.key(), ErrorCode::Unauthorized);

        feed.decimals = decimals;
        feed.min_update_interval_secs = min_update;
        feed.max_change_bps = max_change;
        feed.authority = ctx.accounts.authority.key();
        feed.bump = ctx.bumps.feed;
        feed.initialized = true;
        Ok(())
    }

    pub fn set_price(
        ctx: Context<SetPrice>,
        now_unix: i64,
        new_price: i64,
        conf_bps: u16,
        new_ema: i64,
    ) -> Result<()> {
        // auth
        require_keys_eq!(
            ctx.accounts.authority.key(),
            ctx.accounts.feed.authority,
            CustomError::Unauthorized
        );
        // authoritative chain time
        let in_now_unix: i64 = Clock::get()?.unix_timestamp;
        // call the method on the inner account data
        let feed: &mut PriceFeed = &mut ctx.accounts.feed;
        // ✅ If first update (bootstrap), skip breaker + frequency checks
        if feed.last_update_unix == 0 {
            feed.price = new_price;
            feed.conf_bps = conf_bps;
            feed.ema = new_ema;
            feed.last_update_unix = in_now_unix;
            return Ok(());
        }
        else {

        
            feed.apply_set_price(in_now_unix, new_price, conf_bps, new_ema)?;
        }
        emit!(PriceSet {
            authority: ctx.accounts.authority.key(),
            now_unix: in_now_unix,
            price_micro_usd: new_price,
            conf_bps,
            ema: new_ema,
        });
        Ok(())
    }

    pub fn set_feed_params(ctx: Context<SetFeedParams>, min_update: u32, max_change: u16) -> Result<()> {
        require!(min_update >= 1, ErrorCode::InvalidParam);
        require!(max_change <= 10_000, ErrorCode::InvalidParam);
        let f = &mut ctx.accounts.feed;
        f.min_update_interval_secs = min_update;
        f.max_change_bps = max_change;
        Ok(())
    }

    pub fn set_pause(ctx: Context<AdminOp>, paused: bool) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;
        cfg.paused = paused;
        emit!(PauseSet {
            admin: ctx.accounts.admin.key(),
            paused,
        });
    
        Ok(())
    }

    pub fn set_params(ctx: Context<AdminOp>, staleness_limit: i64) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;
        cfg.staleness_limit = staleness_limit;
        emit!(ParamsSet {
            admin: ctx.accounts.admin.key(),
            staleness_limit,
        });
        Ok(())
    }

    pub fn emergency_stop(ctx: Context<AdminOp>, active: bool) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;
        cfg.emergency_stop = active;
        emit!(EmergencyStopSet { admin: ctx.accounts.admin.key(), active });
        Ok(())
    }
    

    


   

    pub fn admin_mint_ng(
        ctx: Context<AdminMintNg>,
        mmbtu_in_base_units: u64,         // e.g., 1.234567 MMBTU -> 1_234_567 if decimals=6
        min_tokens_out: u64,              // slippage guard if you want (usually = mmbtu_in)
    ) -> Result<()> {
        let cfg = &ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;
        require!(!cfg.emergency_stop, ErrorCode::EmergencyStopped);   // 👈 NEW
        require!(!cfg.paused, ErrorCode::Paused);
        require_keys_eq!(cfg.mint, ctx.accounts.mint.key(), ErrorCode::WrongMint);

        // Optional: price freshness only (no conversion)
        let now = Clock::get()?.unix_timestamp;
        check_price_fresh(&ctx.accounts.feed, now, cfg.staleness_limit)?;

        let tokens_out = mmbtu_to_tokens(mmbtu_in_base_units);
        require!(tokens_out >= min_tokens_out, ErrorCode::Slippage);

        let seeds = &[AUTH_SEED, &[cfg.bump_auth]];
        let signer = &[&seeds[..]];
        let cpi = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to:   ctx.accounts.user_ng_ata.to_account_info(),
                authority: ctx.accounts.mint_authority.to_account_info(),
            },
            signer,
        );
        require_keys_eq!(ctx.accounts.token_program.key(), Token2022::id(), ErrorCode::WrongProgram);
        anchor_spl::token_interface::mint_to(cpi, tokens_out)?;
        // ✅ Event
        emit!(AdminMintedNg {
            admin: ctx.accounts.admin.key(),
            user:  ctx.accounts.user_ng_ata.owner,
            mint:  ctx.accounts.mint.key(),
            user_ata: ctx.accounts.user_ng_ata.key(),
            amount_tokens: tokens_out,
            now_unix: now,
        });
        Ok(())
    }

    pub fn admin_burn_ng(   
        ctx: Context<AdminBurnNg>,
        tokens_in: u64,                   // base units to burn (== mmbtu base units)
        min_mmbtu_out: u64,               // typically equals tokens_in
    ) -> Result<()> {
        let cfg = &ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;
        require!(!cfg.emergency_stop, ErrorCode::EmergencyStopped);   // 👈 NEW
        require!(!cfg.paused, ErrorCode::Paused);
        require_keys_eq!(cfg.mint, ctx.accounts.mint.key(), ErrorCode::WrongMint);

        // Optional: price freshness only (no conversion)
        let now = Clock::get()?.unix_timestamp;
        check_price_fresh(&ctx.accounts.feed, now, cfg.staleness_limit)?;

        let mmbtu_out = tokens_to_mmbtu(tokens_in);
        require!(mmbtu_out >= min_mmbtu_out, ErrorCode::Slippage);

        // Burn from user's ATA (authority = user)
        let cpi_burn = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Burn {
                mint: ctx.accounts.mint.to_account_info(),
                from: ctx.accounts.user_ng_ata.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        );
        require_keys_eq!(ctx.accounts.token_program.key(), Token2022::id(), ErrorCode::WrongProgram);
        anchor_spl::token_interface::burn(cpi_burn, tokens_in)?;

         // ✅ Event
        emit!(AdminBurnedNg {
            admin: ctx.accounts.admin.key(),
            user:  ctx.accounts.user.key(),
            mint:  ctx.accounts.mint.key(),
            user_ata: ctx.accounts.user_ng_ata.key(),
            amount_tokens: tokens_in,
            now_unix: now,
        });
        Ok(())
    }
    // pub fn init_market(
    //     ctx: Context<InitMarket>,
    //     spread_bps: u16,
    //     fee_bps: u16,
    //     ) -> Result<()> {
    //     let cfg = &mut ctx.accounts.config;
    //     require_admin(cfg, &ctx.accounts.admin)?;

    //     require!(spread_bps <= 10_000, ErrorCode::InvalidParam);
    //     require!(fee_bps   <= 10_000, ErrorCode::InvalidParam);

    //     // sanity checks
    //     require_keys_eq!(ctx.accounts.stable_mint.key(), ctx.accounts.stable_treasury.mint, ErrorCode::WrongMint);

    //     cfg.stable_mint    = ctx.accounts.stable_mint.key();
    //     cfg.stable_treasury = ctx.accounts.stable_treasury.key();
    //     cfg.spread_bps     = spread_bps;
    //     cfg.fee_bps        = fee_bps;

    //     Ok(())
    // }




    pub fn buy_ng(
        ctx: Context<BuyNg>,
        ng_amount: u64,
        max_stable_in: u64,  // slippage guard
        ) -> Result<()> {
        let cfg = &ctx.accounts.config;
        //require_admin_or_not_needed(cfg)?; // if you want open access, just check pause/emergency
        require!(!cfg.paused, ErrorCode::Paused);
        require!(!cfg.emergency_stop, ErrorCode::EmergencyStopped);

        let now = Clock::get()?.unix_timestamp;
        check_price_fresh(&ctx.accounts.feed, now, cfg.staleness_limit)?;

        let price_micro = ctx.accounts.feed.price;
        let ng_decimals = ctx.accounts.mint.decimals;
        let st_decimals = ctx.accounts.stable_mint.decimals;

        let (stable_in, fee_stable) = quote_stable_from_ng(
            ng_amount,
            price_micro,
            cfg.spread_bps,
            cfg.fee_bps,
            ng_decimals,
            st_decimals,
            true, // is_buy
        )?;

        let total_stable_in = stable_in
            .checked_add(fee_stable)
            .ok_or(ErrorCode::MathOverflow)?;

        require!(total_stable_in <= max_stable_in, ErrorCode::Slippage);

        // 1) transfer stable from user -> treasury
        require_keys_eq!(ctx.accounts.user_stable_ata.mint, ctx.accounts.stable_mint.key(), ErrorCode::WrongMint);
        require_keys_eq!(ctx.accounts.stable_treasury.mint, ctx.accounts.stable_mint.key(), ErrorCode::WrongMint);
        require_keys_eq!(ctx.accounts.stable_treasury.owner, ctx.accounts.treasury_authority.key(), ErrorCode::Unauthorized);
        
        let cpi_stable = CpiContext::new(
            select_token_program(
                &ctx.accounts.stable_mint,
                &ctx.accounts.token_program,
                &ctx.accounts.token_program_2022,
            )?,
            TransferChecked {
                from: ctx.accounts.user_stable_ata.to_account_info(),
                to:   ctx.accounts.stable_treasury.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
                mint: ctx.accounts.stable_mint.to_account_info(),
            },
        );
        anchor_spl::token_interface::transfer_checked(
            cpi_stable,
            total_stable_in,
            st_decimals,
        )?;

        // 2) mint NG from PDA -> user
        let seeds = &[AUTH_SEED, &[cfg.bump_auth]];
        let signer = &[&seeds[..]];
        let cpi_ng = CpiContext::new_with_signer(
            select_token_program(
                &ctx.accounts.mint,
                &ctx.accounts.token_program,
                &ctx.accounts.token_program_2022,
            )?,
            MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to:   ctx.accounts.user_ng_ata.to_account_info(),
                authority: ctx.accounts.mint_authority.to_account_info(),
            },
            signer,
        );
        anchor_spl::token_interface::mint_to(cpi_ng, ng_amount)?;
        // 🎯 Emit swap event
        emit!(BuyNgExecuted {
            user: ctx.accounts.user.key(),
            ng_amount,
            stable_in,
            fee_stable,
            total_stable_in,
            price_micro_usd: price_micro,
            spread_bps: cfg.spread_bps,
            fee_bps: cfg.fee_bps,
            now_unix: now,
        });
        Ok(())
    }
    pub fn sell_ng(
        ctx: Context<SellNg>,
        ng_amount: u64,
        min_stable_out: u64, // slippage guard
        ) -> Result<()> {
        let cfg = &ctx.accounts.config;
        require!(!cfg.paused, ErrorCode::Paused);
        require!(!cfg.emergency_stop, ErrorCode::EmergencyStopped);

        let now = Clock::get()?.unix_timestamp;
        check_price_fresh(&ctx.accounts.feed, now, cfg.staleness_limit)?;

        let price_micro = ctx.accounts.feed.price;
        let ng_decimals = ctx.accounts.mint.decimals;
        let st_decimals = ctx.accounts.stable_mint.decimals;

        let (stable_out, fee_stable) = quote_stable_from_ng(
            ng_amount,
            price_micro,
            cfg.spread_bps,
            cfg.fee_bps,
            ng_decimals,
            st_decimals,
            false, // is_buy = false => user selling NG
        )?;

        // fee can be taken by treasury (i.e. user receives stable_out, treasury keeps fee)
        require!(stable_out >= min_stable_out, ErrorCode::Slippage);
        // choose correct token program for STABLE mint (USDC → classic SPL)
        require_keys_eq!(ctx.accounts.user_stable_ata.mint, ctx.accounts.stable_mint.key(), ErrorCode::WrongMint);
        require_keys_eq!(ctx.accounts.stable_treasury.mint, ctx.accounts.stable_mint.key(), ErrorCode::WrongMint);
        require_keys_eq!(ctx.accounts.stable_treasury.owner, ctx.accounts.treasury_authority.key(), ErrorCode::Unauthorized);
        
        // 1) burn NG from user
        let cpi_burn = CpiContext::new(
            select_token_program(
                &ctx.accounts.mint,
                &ctx.accounts.token_program,
                &ctx.accounts.token_program_2022,
            )?,
            Burn {
                mint: ctx.accounts.mint.to_account_info(),
                from: ctx.accounts.user_ng_ata.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        );
        anchor_spl::token_interface::burn(cpi_burn, ng_amount)?;

        // 2) transfer stable from treasury -> user (stable_out)
        let available = ctx.accounts.stable_treasury.amount;
        require!(available >= stable_out + fee_stable, ErrorCode::MathOverflow);
        
        let cpi_stable = CpiContext::new(
            select_token_program(
                &ctx.accounts.stable_mint,
                &ctx.accounts.token_program,
                &ctx.accounts.token_program_2022,
            )?,
            TransferChecked {
                from: ctx.accounts.stable_treasury.to_account_info(),
                to:   ctx.accounts.user_stable_ata.to_account_info(),
                authority: ctx.accounts.treasury_authority.to_account_info(),
                mint: ctx.accounts.stable_mint.to_account_info(),
            },
        );
        let cfg = &ctx.accounts.config;
        // treasury_authority must be a PDA with proper seeds/signer
        let seeds: &[&[u8]] = &[TREASURY_AUTH_SEED,&[cfg.treasury_auth_bump],]; // example
        let signer = &[&seeds[..]];
        let cpi_stable = cpi_stable.with_signer(signer);

        anchor_spl::token_interface::transfer_checked(
            cpi_stable,
            stable_out,
            st_decimals,
        )?;
        
        // 🎯 Emit swap event
        emit!(SellNgExecuted {
            user: ctx.accounts.user.key(),
            ng_amount,
            stable_out,
            fee_stable,
            price_micro_usd: price_micro,
            spread_bps: cfg.spread_bps,
            fee_bps: cfg.fee_bps,
            now_unix: now,
        });
        // NOTE: fee_stable remains in treasury as “house edge” if you want

        Ok(())
    }

    pub fn init_treasury(
        ctx: Context<InitTreasury>,
        spread_bps: u16,
        fee_bps: u16,
        ) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;

        require!(spread_bps <= 10_000, ErrorCode::InvalidParam);
        require!(fee_bps   <= 10_000, ErrorCode::InvalidParam);

        // Check PDA is correct
        let (treasury_auth_pda, bump) =
            Pubkey::find_program_address(&[TREASURY_AUTH_SEED], ctx.program_id);
        require_keys_eq!(treasury_auth_pda, ctx.accounts.treasury_authority.key(), ErrorCode::Unauthorized);

        // Check treasury token account is correct: USDC mint + owned by treasury_authority PDA
        require_keys_eq!(
            ctx.accounts.stable_mint.key(),
            ctx.accounts.stable_treasury.mint,
            ErrorCode::WrongMint
        );
        require_keys_eq!(
            ctx.accounts.treasury_authority.key(),
            ctx.accounts.stable_treasury.owner,
            ErrorCode::Unauthorized
        );

        cfg.stable_mint        = ctx.accounts.stable_mint.key();
        cfg.stable_treasury    = ctx.accounts.stable_treasury.key();
        cfg.spread_bps         = spread_bps;
        cfg.fee_bps            = fee_bps;
        cfg.treasury_auth_bump = bump;

        Ok(())
    }
    pub fn withdraw_treasury(
    ctx: Context<WithdrawTreasury>,
    amount: u64,
    ) -> Result<()> {
        let cfg = &ctx.accounts.config;
        require_admin(cfg, &ctx.accounts.admin)?;

        require_keys_eq!(ctx.accounts.stable_mint.key(), cfg.stable_mint, ErrorCode::WrongMint);
        require_keys_eq!(ctx.accounts.stable_treasury.key(), cfg.stable_treasury, ErrorCode::BadFeedAccount);

        require!(ctx.accounts.stable_treasury.amount >= amount, ErrorCode::MathOverflow);

        let st_decimals = ctx.accounts.stable_mint.decimals;

        let seeds: &[&[u8]] = &[
            TREASURY_AUTH_SEED,
            &[cfg.treasury_auth_bump],
        ];
        let signer = &[&seeds[..]];

        let cpi_accounts = SplTransferChecked {
            from:      ctx.accounts.stable_treasury.to_account_info(),
            to:        ctx.accounts.destination_stable_ata.to_account_info(),
            authority: ctx.accounts.treasury_authority.to_account_info(),
            mint:      ctx.accounts.stable_mint.to_account_info(),
        };

        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer,
        );

        spl_transfer_checked(cpi_ctx, amount, st_decimals)?;

        Ok(())
    }









}

// ---------------------
// Accounts
// ---------------------
#[derive(Accounts)]
pub struct InitFeed<'info> {
    #[account(
        init,
        payer = payer,
        seeds = [b"ng_feed"],
        bump,
        // Adjust space if you add/remove fields
        space = 8 + PriceFeed::SIZE,
    )]
    pub feed: Account<'info, PriceFeed>,
    /// CHECK: your multisig/controller key
    pub authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetPrice<'info> {
    #[account(mut, seeds = [b"ng_feed"], bump = feed.bump)]
    pub feed: Account<'info, PriceFeed>,
    pub authority: Signer<'info>,
}


#[derive(Accounts)]
pub struct SetFeedParams<'info> {
    #[account(mut, seeds=[b"ng_feed"], bump=feed.bump, has_one = authority)]
    pub feed: Account<'info, PriceFeed>,
    pub authority: Signer<'info>,
}
// ---------------------
// Errors
// ---------------------
#[error_code]
pub enum CustomError {
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Timestamp not increasing")]
    StaleTime,
    #[msg("Updates too frequent")]
    TooFrequent,
    #[msg("Circuit breaker tripped")]
    Breaker,
}
// ---- helpers on top of lib.rs ----
/// 1 NG token == 1 MMBTU (in base units = 10^decimals)
#[inline]
fn mmbtu_to_tokens(mmbtu_base_units: u64) -> u64 { mmbtu_base_units }

#[inline]
fn tokens_to_mmbtu(tokens: u64) -> u64 { tokens }

#[inline]
fn check_price_fresh(pf: &PriceFeed, now: i64, staleness_limit: i64) -> Result<()> {
    require!(pf.price > 0, ErrorCode::StalePrice);
    
    let dt = now.checked_sub(pf.last_update_unix).ok_or(ErrorCode::MathOverflow)?;
    require!(dt <= staleness_limit, ErrorCode::StalePrice);
    Ok(())
}


pub fn require_admin(cfg: &Account<Config>, admin: &Signer) -> Result<()> {
        require_keys_eq!(cfg.admin, admin.key(), ErrorCode::Unauthorized);
        Ok(())
    }


fn select_token_program<'info>(
    mint: &InterfaceAccount<'info, IfMint>,
    spl_token_program: &UncheckedAccount<'info>,
    spl_token2022_program: &UncheckedAccount<'info>,
) -> Result<AccountInfo<'info>> {
    let owner = mint.to_account_info().owner;

    if *owner == SPL_TOKEN_PROGRAM_ID {
        // Classic SPL USDC/USDT
        require_keys_eq!(spl_token_program.key(), SPL_TOKEN_PROGRAM_ID, ErrorCode::WrongProgram);
        Ok(spl_token_program.to_account_info())
    } else if *owner == SPL_TOKEN_2022_PROGRAM_ID {
        // Token-2022 (your NG mint)
        require_keys_eq!(spl_token2022_program.key(), SPL_TOKEN_2022_PROGRAM_ID, ErrorCode::WrongProgram);
        Ok(spl_token2022_program.to_account_info())
    } else {
        Err(ErrorCode::WrongProgram.into())
    }
}


fn quote_stable_from_ng(
    ng_amount: u64,        // NG in base units
    price_micro_usd: i64,  // oracle price (microUSD per MMBtu)
    spread_bps: u16,       // spread (add for buy, subtract for sell)
    fee_bps: u16,          // protocol fee (bps on notional)
    ng_decimals: u8,
    st_decimals: u8,
    is_buy: bool,          // true = user buys NG, false = user sells NG
) -> Result<(u64 /* stable */, u64 /* fee */)> {
    require!(price_micro_usd > 0, ErrorCode::StalePrice);

    let price = price_micro_usd as i128; // microUSD / NG (since 1 NG = 1 MMBtu)

    // Adjust price for spread (buy above, sell below)
    let spread = spread_bps as i128;
    let mut effective_price = price;

    if is_buy {
        // price * (1 + spread/10_000)
        effective_price = price
            .checked_mul(10_000 + spread)
            .and_then(|v| v.checked_div(10_000))
            .ok_or(ErrorCode::MathOverflow)?;
    } else {
        // price * (1 - spread/10_000)
        effective_price = price
            .checked_mul(10_000 - spread)
            .and_then(|v| v.checked_div(10_000))
            .ok_or(ErrorCode::MathOverflow)?;
    }

    // Now compute notional in microUSD:
    //
    // notional_micro = (ng_amount / 10^ng_decimals) * effective_price
    // in integer math:
    //
    // notional_micro = ng_amount * effective_price / 10^ng_decimals
    //
    let ng_amount_i = ng_amount as i128;
    let scale_ng = 10u128.pow(ng_decimals as u32) as i128;

    let notional_micro = ng_amount_i
        .checked_mul(effective_price)
        .and_then(|v| v.checked_div(scale_ng))
        .ok_or(ErrorCode::MathOverflow)?;

    // Convert microUSD -> stable smallest units:
    //
    // 1 USD = 10^st_decimals stable units
    // 1 USD = 1_000_000 microUSD
    //
    // stable_units = notional_micro * 10^st_decimals / 1_000_000
    let scale_st = 10u128.pow(st_decimals as u32) as i128;

    let stable_units_i = notional_micro
        .checked_mul(scale_st)
        .and_then(|v| v.checked_div(1_000_000))
        .ok_or(ErrorCode::MathOverflow)?;

    require!(stable_units_i > 0, ErrorCode::MathOverflow);
    let stable_units = stable_units_i as u64;

    // fee on stable notional
    let fee_i = (stable_units_i)
        .checked_mul(fee_bps as i128)
        .and_then(|v| v.checked_div(10_000))
        .ok_or(ErrorCode::MathOverflow)?;

    let fee = fee_i as u64;

    Ok((stable_units, fee))
}
#[error_code]
pub enum ErrorCode {
    #[msg("Unauthorized")] Unauthorized,
    #[msg("Transfers are paused")] Paused,
    #[msg("Price is stale")] StalePrice,
    #[msg("Wrong mint")] WrongMint,
    #[msg("Slippage exceeded")] Slippage,
    #[msg("Bad Feed Account")] BadFeedAccount,
    #[msg("Wrong token program for this mint")] WrongProgram,
    #[msg("Emergency stop is active")] EmergencyStopped,
    #[msg("Math overflow")] MathOverflow,
    #[msg("Invalid parameter")] InvalidParam,
    #[msg("Already initialized")] AlreadyInitialized,
}

// #[derive(Accounts)]
// pub struct InitMarket<'info> {
//     #[account(mut, seeds=[CFG_SEED], bump)]
//     pub config: Account<'info, Config>,
//     pub admin: Signer<'info>,

//     pub stable_mint: InterfaceAccount<'info, IfMint>,
//     #[account(mut)]
//     pub stable_treasury: InterfaceAccount<'info, IfTokenAccount>,
// }

#[derive(Accounts)]
pub struct BuyNg<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    #[account(mut, seeds=[b"ng_feed"], bump)]
    pub feed: Account<'info, PriceFeed>,

    // NG mint and user ATA
    #[account(mut, constraint = config.mint == mint.key() @ ErrorCode::WrongMint)]
    pub mint: InterfaceAccount<'info, IfMint>,
    #[account(mut,
        constraint = user_ng_ata.mint == mint.key() @ ErrorCode::WrongMint)]
    pub user_ng_ata: InterfaceAccount<'info, IfTokenAccount>,

    // Stable mint & accounts
    #[account(mut)]
    pub stable_mint: InterfaceAccount<'info, IfMint>,

    #[account(mut)]
    pub user_stable_ata: InterfaceAccount<'info, IfTokenAccount>,

    #[account(mut)]
    pub stable_treasury: InterfaceAccount<'info, IfTokenAccount>,

    /// CHECK: PDA that owns `stable_treasury`
    #[account(seeds=[TREASURY_AUTH_SEED], bump = config.treasury_auth_bump)]
    pub treasury_authority: UncheckedAccount<'info>,

    // NG mint authority PDA
    /// CHECK:
    #[account(seeds=[AUTH_SEED], bump = config.bump_auth)]
    pub mint_authority: UncheckedAccount<'info>,

    /// CHECK: classic SPL Token program (Tokenkeg...)
    pub token_program: UncheckedAccount<'info>,
    /// CHECK: Token-2022 program (TokenzQd...)
    pub token_program_2022: UncheckedAccount<'info>,
    pub user: Signer<'info>,
}

#[derive(Accounts)]
pub struct SellNg<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    #[account(mut, seeds=[b"ng_feed"], bump)]
    pub feed: Account<'info, PriceFeed>,

    // NG side
    #[account(mut, constraint = config.mint == mint.key() @ ErrorCode::WrongMint)]
    pub mint: InterfaceAccount<'info, IfMint>,
    #[account(mut, constraint = user_ng_ata.mint == mint.key() @ ErrorCode::WrongMint)]
    pub user_ng_ata: InterfaceAccount<'info, IfTokenAccount>,

    // Stable side
    #[account(mut)]
    pub stable_mint: InterfaceAccount<'info, IfMint>,

    #[account(mut)]
    pub user_stable_ata: InterfaceAccount<'info, IfTokenAccount>,

    #[account(mut)]
    pub stable_treasury: InterfaceAccount<'info, IfTokenAccount>,

    /// CHECK: PDA that owns `stable_treasury`
    #[account(seeds=[TREASURY_AUTH_SEED], bump = config.treasury_auth_bump)]
    pub treasury_authority: UncheckedAccount<'info>,

    /// CHECK: classic SPL Token program (Tokenkeg...)
    pub token_program: UncheckedAccount<'info>,
    /// CHECK: Token-2022 program (TokenzQd...)
    pub token_program_2022: UncheckedAccount<'info>,
    pub user: Signer<'info>,
}
#[derive(Accounts)]
pub struct WithdrawTreasury<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    pub admin: Signer<'info>,

    // Stable mint (USDC, classic SPL)
    #[account(
        mut,
        constraint = stable_mint.key() == config.stable_mint @ ErrorCode::WrongMint
    )]
    pub stable_mint: Account<'info, SplMint>,

    // Treasury ATA (owned by treasury_authority PDA)
    #[account(
        mut,
        constraint = stable_treasury.key() == config.stable_treasury @ ErrorCode::BadFeedAccount
    )]
    pub stable_treasury: Account<'info, SplTokenAccount>,

    /// CHECK: PDA that owns `stable_treasury`
    #[account(
        seeds=[TREASURY_AUTH_SEED],
        bump = config.treasury_auth_bump
    )]
    pub treasury_authority: UncheckedAccount<'info>,

    // Destination (admin USDC ATA)
    #[account(
        mut,
        constraint = destination_stable_ata.mint == stable_mint.key() @ ErrorCode::WrongMint
    )]
    pub destination_stable_ata: Account<'info, SplTokenAccount>,

    pub token_program: Program<'info, SplTokenProgram>, // 👈 only classic Tokenkeg
}


#[account]
pub struct Config {
    pub admin: Pubkey,
    pub mint: Pubkey,          // PEGGED_MINT (Token-2022)
    pub feed: Pubkey,          // PriceFeed account
    pub paused: bool,
    pub staleness_limit: i64,  // seconds
    pub bump_auth: u8,
    pub emergency_stop: bool, 
    pub initialized: bool ,        // PDA bump for mint authority
     // --- NEW: market-maker config ---
    pub stable_mint: Pubkey,       // e.g. USDC / USDT mint
    pub stable_treasury: Pubkey,   // program-owned ATA holding stablecoin
    pub spread_bps: u16,           // buy/sell spread around oracle (e.g. 50 = 0.50%)
    pub fee_bps: u16,              // protocol fee (optional; set 0 if you want pure peg)
    pub treasury_auth_bump: u8,     // bump for TREASURY_AUTH_SEED
}
// audit: const expr; safe, false positive
impl Config { pub const SIZE: usize =
            32 * 5 + // admin, mint, feed, stable_mint, stable_treasury
            1 +      // paused
            8 +      // staleness_limit
            1 +      // bump_auth
            1 +      // emergency_stop
            1 +      // initialized
            2 +      // spread_bps
            2 +      // fee_bps
            1;       // treasury_auth_bump
         }



#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(init, payer=payer, seeds=[CFG_SEED], bump, space=8+Config::SIZE)]
    pub config: Account<'info, Config>,
    /// CHECK: admin
    pub admin: Signer<'info>,  

    pub mint: InterfaceAccount<'info, IfMint>,   // PEGGED_MINT
    /// CHECK:
    pub feed: UncheckedAccount<'info>,

    /// CHECK: PDA used as mint authority of PEGGED_MINT
    #[account(seeds=[AUTH_SEED], bump)]
    pub mint_authority: UncheckedAccount<'info>,

    #[account(mut)] pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitTreasury<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    pub admin: Signer<'info>,

    pub stable_mint: InterfaceAccount<'info, IfMint>,

    #[account(mut)]
    pub stable_treasury: InterfaceAccount<'info, IfTokenAccount>,

    /// CHECK: PDA that will own stable_treasury
    #[account(mut)]
    pub treasury_authority: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct AdminOp<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct AdminMintNg<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    #[account(mut, constraint = config.mint == mint.key() @ ErrorCode::WrongMint)]
    pub mint: InterfaceAccount<'info, IfMint>,

    #[account(mut,
        constraint = user_ng_ata.mint == mint.key() @ ErrorCode::WrongMint)]
    pub user_ng_ata: InterfaceAccount<'info, IfTokenAccount>,

    /// CHECK: PDA that is the mint authority for `mint`
    #[account(seeds=[AUTH_SEED], bump = config.bump_auth)]
    pub mint_authority: UncheckedAccount<'info>,

    // Optional sanity (fresh price)
    #[account(seeds=[b"ng_feed"], bump)]
    pub feed: Account<'info, PriceFeed>,

    pub token_program: Program<'info, Token2022>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct AdminBurnNg<'info> {
    #[account(mut, seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    #[account(mut, constraint = config.mint == mint.key() @ ErrorCode::WrongMint)]
    pub mint: InterfaceAccount<'info, IfMint>,

    #[account(mut,
        constraint = user_ng_ata.mint == mint.key() @ ErrorCode::WrongMint)]
    pub user_ng_ata: InterfaceAccount<'info, IfTokenAccount>,

    // user must sign to burn from their ATA OR you can require admin acts as delegate
    pub user: Signer<'info>,

    // Optional sanity (fresh price)
    #[account(seeds=[b"ng_feed"], bump)]
    pub feed: Account<'info, PriceFeed>,

    pub token_program: Program<'info, Token2022>,
    pub admin: Signer<'info>,
}




#[account]
pub struct PriceFeed {
    pub price: i64,                 // microUSD per MMBtu (example)
    pub decimals: u8,
    pub last_update_unix: i64,
    pub conf_bps: u16,
    pub ema: i64,
    pub min_update_interval_secs: u32,
    pub max_change_bps: u16,
    pub authority: Pubkey,
    pub bump: u8,
    pub initialized: bool,
}

// ✅ NO attribute here
impl PriceFeed {
    pub const SIZE: usize = 8 + 1 + 8 + 2 + 8 + 4 + 2 + 32 + 1 + 1; // = 66
    pub fn apply_set_price(
        &mut self,
        now_unix: i64,
        new_price: i64,
        conf_bps: u16,
        new_ema: i64,
    ) -> Result<()> {
        require!(now_unix > self.last_update_unix, CustomError::StaleTime);
        let dt = now_unix.checked_sub(self.last_update_unix).ok_or(ErrorCode::MathOverflow)?;
        let dt_u32 = u32::try_from(dt).map_err(|_| ErrorCode::MathOverflow)?;
        require!(dt_u32 >= self.min_update_interval_secs, CustomError::TooFrequent);

        // circuit breaker
        let old = self.price.max(1);
        let num = (new_price as i128).checked_sub(old as i128).ok_or(ErrorCode::MathOverflow)?;
        let num_abs = num.abs();
        let delta_bps = num_abs
           .checked_mul(10_000)
           .and_then(|x| x.checked_div(old as i128))
           .ok_or(ErrorCode::MathOverflow)?;
        require!(delta_bps <= self.max_change_bps as i128, CustomError::Breaker);

        self.price = new_price;
        self.conf_bps = conf_bps;
        self.ema = new_ema;
        self.last_update_unix = now_unix;
        Ok(())
    }
}




#[derive(Accounts)]
pub struct ExecuteHook<'info> {
    // Your config (to read pause / emergency flags, mint allowlist, etc.)
    #[account(seeds=[CFG_SEED], bump)]
    pub config: Account<'info, Config>,

    // Mint being transferred (must match your pegged mint in config)
    pub mint: InterfaceAccount<'info, IfMint>,

    // Source & destination (provided by Token-2022)
    pub from: InterfaceAccount<'info, IfTokenAccount>,
    pub to:   InterfaceAccount<'info, IfTokenAccount>,

    /// CHECK: Owner or delegate that authorized the transfer
    pub owner_delegate: UncheckedAccount<'info>,

    // Optional: your price feed or any other read-only account you verify
    /// CHECK:
    pub feed: UncheckedAccount<'info>,
}
