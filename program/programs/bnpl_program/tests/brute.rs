//! Brute-force test suite for `bnpl_program`, run against the real compiled SBF binary
//! inside LiteSVM (no validator needed).
//!
//!   anchor build            # produces target/deploy/bnpl_program.so
//!   cargo test -p bnpl_program --test brute
//!
//! Override the binary location with BNPL_SO=/path/to/bnpl_program.so.
//!
//! Layout
//!   1. harness (accounts, token helpers, tx sending, raw state decoders)
//!   2. spec tests: one per TC-01..TC-35 of the Capstone spec (names carry TC/REQ ids)
//!   3. due-date enforcement and merchant-approval tests (additions to the spec)
//!   4. a model-based fuzzer that predicts success/failure and every balance from a
//!      pure-Rust model and reconciles against the chain after every transaction.

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        clock::Clock, instruction::Instruction, program_option::COption, program_pack::Pack,
    },
    system_program, InstructionData, ToAccountMetas,
};
use anchor_spl::{
    associated_token::get_associated_token_address,
    token::spl_token::{
        self,
        state::{Account as TokAcc, AccountState, Mint},
    },
};
use bnpl_program::{accounts, instruction};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

// ───────────────────────────── error codes ──────────────────────────────
// BnplError starts at 6000, in declaration order (spec errors first, additions last).
const POOL_ALREADY_INITIALIZED: u32 = 6000;
const INVALID_REPAYMENT_PERIOD: u32 = 6001;
const CUSTOMER_ACCOUNT_ALREADY_EXISTS: u32 = 6002;
const UNAUTHORIZED_CREDIT_LIMIT_UPDATE: u32 = 6003;
const CREDIT_LIMIT_BELOW_USED_CREDIT: u32 = 6004;
const MERCHANT_ACCOUNT_ALREADY_EXISTS: u32 = 6005;
const INVALID_LIQUIDITY_AMOUNT: u32 = 6006;
const UNAUTHORIZED_LIQUIDITY_WITHDRAWAL: u32 = 6007;
const INSUFFICIENT_WITHDRAWABLE_LIQUIDITY: u32 = 6008;
const INVALID_TOKEN_ACCOUNT: u32 = 6009;
const INVALID_PURCHASE_AMOUNT: u32 = 6010;
#[allow(dead_code)]
const WRONG_CUSTOMER: u32 = 6011;
const MERCHANT_NOT_REGISTERED: u32 = 6012;
const CREDIT_LIMIT_EXCEEDED: u32 = 6013;
const INSUFFICIENT_VAULT_LIQUIDITY: u32 = 6014;
const INVALID_SETTLEMENT_ACCOUNT: u32 = 6015;
const DUPLICATE_PURCHASE: u32 = 6016;
#[allow(dead_code)]
const WRONG_REPAYER: u32 = 6017;
const INVALID_REPAYMENT_AMOUNT: u32 = 6018;
const REPAYMENT_EXCEEDS_DEBT: u32 = 6019;
const INVALID_CUSTOMER_TOKEN_ACCOUNT: u32 = 6020;
const MATH_OVERFLOW: u32 = 6021;
const UNAUTHORIZED_MERCHANT_UPDATE: u32 = 6022;
const CUSTOMER_HAS_OVERDUE_PURCHASE: u32 = 6023;
const PURCHASE_NOT_OUTSTANDING: u32 = 6024;
const PURCHASE_NOT_OVERDUE: u32 = 6025;
const UNAUTHORIZED_POOL_INITIALIZATION: u32 = 6026;

// Anchor framework error codes.
const CONSTRAINT_SEEDS: u32 = 2006;
const CONSTRAINT_DUPLICATE_MUTABLE: u32 = 2040;
const ACCOUNT_NOT_INITIALIZED: u32 = 3012;

const ST_OUTSTANDING: u8 = 0;
const ST_REPAID: u8 = 1;
const ST_OVERDUE: u8 = 2;

const PERIOD: i64 = 7 * 86_400; // default repayment period for tests
const T0: i64 = 1_700_000_000; // default clock

// ───────────────────────────── harness ──────────────────────────────────

fn so_path() -> String {
    if let Ok(p) = std::env::var("BNPL_SO") {
        return p;
    }
    let start = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut dir = start.clone();
    loop {
        let cand = dir.join("target/deploy/bnpl_program.so");
        if cand.exists() {
            return cand.to_string_lossy().into_owned();
        }
        if !dir.pop() {
            break;
        }
    }
    panic!(
        "bnpl_program.so not found in any target/deploy above {} - run `anchor build`, or set BNPL_SO=/path/to/bnpl_program.so",
        start.display()
    );
}

fn clock_id() -> Pubkey {
    "SysvarC1ock11111111111111111111111111111111".parse().unwrap()
}
fn program_id() -> Pubkey {
    bnpl_program::ID
}
/// The program's ProgramData PDA under the upgradeable loader.
fn program_data_pda() -> Pubkey {
    Pubkey::find_program_address(&[program_id().as_ref()], &bnpl_program::BPF_LOADER_UPGRADEABLE_ID).0
}

fn pool_pda() -> Pubkey {
    Pubkey::find_program_address(&[b"pool"], &program_id()).0
}
fn credit_pda(customer: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"credit", customer.as_ref()], &program_id()).0
}
fn merchant_pda(wallet: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"merchant", wallet.as_ref()], &program_id()).0
}
fn purchase_pda(customer: &Pubkey, id: &[u8; 16]) -> Pubkey {
    Pubkey::find_program_address(&[b"purchase", customer.as_ref(), id.as_ref()], &program_id()).0
}
/// Deterministic 16-byte purchase id from a small number.
fn pid(n: u64) -> [u8; 16] {
    (n as u128).to_le_bytes()
}

#[derive(Debug, Clone)]
struct Fail {
    custom: Option<u32>,
    text: String,
}
type Tx = Result<(), Fail>;

fn parse_custom(s: &str) -> Option<u32> {
    let i = s.find("Custom(")? + "Custom(".len();
    let rest = &s[i..];
    let j = rest.find(')')?;
    rest[..j].parse().ok()
}

#[derive(Clone)]
struct Actor {
    kp_bytes: [u8; 64],
    key: Pubkey,
    /// Token account of this wallet for the pool mint.
    ata: Pubkey,
}
impl Actor {
    fn kp(&self) -> Keypair {
        Keypair::try_from(&self.kp_bytes[..]).unwrap()
    }
}

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    mint: Pubkey,
    pool: Pubkey,
    vault: Pubkey,
}

impl Env {
    /// Fresh VM with the program loaded, the clock at T0 and an initialized pool.
    fn new() -> Env {
        Env::with_pool(PERIOD, 0)
    }
    fn with_pool(period: i64, reserve: u64) -> Env {
        let mut e = Env::bare();
        e.init_pool_as_admin(period, reserve).expect("initialize_pool");
        e
    }
    /// VM + mint + admin, but no pool yet.
    fn bare() -> Env {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(program_id(), so_path())
            .expect("failed to load the BNPL .so (see so_path)");
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        // The test admin plays the program's upgrade authority.
        put_program_data(&mut svm, program_data_pda(), admin.pubkey());
        let mint = Pubkey::new_unique();
        put_mint(&mut svm, mint, admin.pubkey());
        let pool = pool_pda();
        let vault = get_associated_token_address(&pool, &mint);
        let mut e = Env { svm, admin, mint, pool, vault };
        e.set_clock(T0);
        e
    }

    fn send(&mut self, ix: Instruction, signers: &[&Keypair]) -> Tx {
        self.svm.expire_blockhash();
        let tx = Transaction::new_signed_with_payer(
            &[ix],
            Some(&signers[0].pubkey()),
            signers,
            self.svm.latest_blockhash(),
        );
        match self.svm.send_transaction(tx) {
            Ok(_) => Ok(()),
            Err(e) => {
                let text = format!("{:?} | logs: {:?}", e.err, e.meta.logs);
                Err(Fail { custom: parse_custom(&format!("{:?}", e.err)), text })
            }
        }
    }

    fn fund_sol(&mut self, k: &Pubkey) {
        self.svm.airdrop(k, 10_000_000_000).unwrap();
    }

    /// New funded wallet with a token account holding `tokens` of the pool mint.
    fn actor(&mut self, tokens: u64) -> Actor {
        let kp = Keypair::new();
        self.fund_sol(&kp.pubkey());
        let ata = Pubkey::new_unique();
        put_token(&mut self.svm, ata, self.mint, kp.pubkey(), tokens);
        Actor { kp_bytes: kp.to_bytes(), key: kp.pubkey(), ata }
    }

    fn token_balance(&self, a: &Pubkey) -> u64 {
        let acc = self.svm.get_account(a).unwrap_or_else(|| panic!("missing token acct {a}"));
        TokAcc::unpack(&acc.data).unwrap().amount
    }
    fn vault_balance(&self) -> u64 {
        self.token_balance(&self.vault)
    }
    fn set_clock(&mut self, ts: i64) {
        let mut c: Clock = self.svm.get_sysvar();
        c.unix_timestamp = ts;
        self.svm.set_sysvar(&c);
    }
    fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    // ── IX-01 initialize_pool ───────────────────────────────────────────
    fn init_pool_ix(&self, admin: &Pubkey, mint: Pubkey, period: i64, reserve: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::InitializePool {
                admin: *admin,
                pool_config: self.pool,
                settlement_mint: mint,
                vault_token_account: get_associated_token_address(&self.pool, &mint),
                system_program: system_program::ID,
                token_program: spl_token::ID,
                associated_token_program: anchor_spl::associated_token::ID,
                program_data: program_data_pda(),
            }
            .to_account_metas(None),
            data: instruction::InitializePool {
                repayment_period_seconds: period,
                minimum_liquidity_reserve: reserve,
            }
            .data(),
        }
    }
    fn init_pool_as_admin(&mut self, period: i64, reserve: u64) -> Tx {
        let ix = self.init_pool_ix(&self.admin.pubkey(), self.mint, period, reserve);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    // ── IX-02 / IX-03 credit ────────────────────────────────────────────
    fn create_credit(&mut self, c: &Actor) -> Tx {
        let ix = Instruction {
            program_id: program_id(),
            accounts: accounts::CreateCustomerCredit {
                customer: c.key,
                customer_credit: credit_pda(&c.key),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: instruction::CreateCustomerCredit {}.data(),
        };
        self.send(ix, &[&c.kp()])
    }
    fn set_limit_ix(&self, signer: &Pubkey, customer: &Pubkey, new_limit: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::SetCreditLimit {
                admin: *signer,
                pool_config: self.pool,
                customer: *customer,
                customer_credit: credit_pda(customer),
            }
            .to_account_metas(None),
            data: instruction::SetCreditLimit { new_limit }.data(),
        }
    }
    fn set_limit(&mut self, c: &Actor, new_limit: u64) -> Tx {
        let ix = self.set_limit_ix(&self.admin.pubkey(), &c.key, new_limit);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    // ── IX-04 merchants ─────────────────────────────────────────────────
    fn register_merchant(&mut self, m: &Actor) -> Tx {
        let ix = Instruction {
            program_id: program_id(),
            accounts: accounts::RegisterMerchant {
                merchant: m.key,
                merchant_account: merchant_pda(&m.key),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: instruction::RegisterMerchant {}.data(),
        };
        self.send(ix, &[&m.kp()])
    }
    fn set_active_ix(&self, signer: &Pubkey, wallet: &Pubkey, active: bool) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::SetMerchantActive {
                admin: *signer,
                pool_config: self.pool,
                merchant: *wallet,
                merchant_account: merchant_pda(wallet),
            }
            .to_account_metas(None),
            data: instruction::SetMerchantActive { active }.data(),
        }
    }
    fn set_active(&mut self, m: &Actor, active: bool) -> Tx {
        let ix = self.set_active_ix(&self.admin.pubkey(), &m.key, active);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }
    /// Merchant self-registers, then the admin approves.
    fn onboard_merchant(&mut self, m: &Actor) {
        ok(self.register_merchant(m));
        ok(self.set_active(m, true));
    }

    // ── IX-05 liquidity ─────────────────────────────────────────────────
    fn deposit_ix(&self, p: &Actor, amount: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::DepositLiquidity {
                provider: p.key,
                pool_config: self.pool,
                vault_token_account: self.vault,
                provider_token_account: p.ata,
                settlement_mint: self.mint,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::DepositLiquidity { amount }.data(),
        }
    }
    fn deposit(&mut self, p: &Actor, amount: u64) -> Tx {
        let ix = self.deposit_ix(p, amount);
        self.send(ix, &[&p.kp()])
    }
    fn withdraw_ix(&self, signer: &Pubkey, recipient: Pubkey, amount: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::WithdrawLiquidity {
                admin: *signer,
                pool_config: self.pool,
                vault_token_account: self.vault,
                recipient_token_account: recipient,
                settlement_mint: self.mint,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::WithdrawLiquidity { amount }.data(),
        }
    }
    /// Admin withdrawal to a token account owned by the admin.
    fn withdraw(&mut self, recipient: Pubkey, amount: u64) -> Tx {
        let ix = self.withdraw_ix(&self.admin.pubkey(), recipient, amount);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }
    /// A token account owned by the admin (valid withdrawal recipient).
    fn admin_ata(&mut self) -> Pubkey {
        let a = Pubkey::new_unique();
        put_token(&mut self.svm, a, self.mint, self.admin.pubkey(), 0);
        a
    }

    // ── IX-06 authorize_purchase ────────────────────────────────────────
    fn authorize_ix(&self, c: &Actor, m: &Actor, id: [u8; 16], amount: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::AuthorizePurchase {
                customer: c.key,
                pool_config: self.pool,
                customer_credit: credit_pda(&c.key),
                merchant: m.key,
                merchant_account: merchant_pda(&m.key),
                purchase_record: purchase_pda(&c.key, &id),
                vault_token_account: self.vault,
                merchant_token_account: m.ata,
                settlement_mint: self.mint,
                clock: clock_id(),
                system_program: system_program::ID,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::AuthorizePurchase { amount, purchase_id: id }.data(),
        }
    }
    fn authorize(&mut self, c: &Actor, m: &Actor, id: [u8; 16], amount: u64) -> Tx {
        let ix = self.authorize_ix(c, m, id, amount);
        self.send(ix, &[&c.kp()])
    }

    // ── IX-07 repay_purchase ────────────────────────────────────────────
    /// `signer` pays, using the credit/purchase PDAs of `owner`.
    fn repay_ix(&self, signer: &Actor, owner: &Pubkey, id: [u8; 16], amount: u64) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::RepayPurchase {
                customer: signer.key,
                pool_config: self.pool,
                customer_credit: credit_pda(owner),
                purchase_record: purchase_pda(owner, &id),
                customer_token_account: signer.ata,
                vault_token_account: self.vault,
                settlement_mint: self.mint,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::RepayPurchase { amount, purchase_id: id }.data(),
        }
    }
    fn repay(&mut self, c: &Actor, id: [u8; 16], amount: u64) -> Tx {
        let ix = self.repay_ix(c, &c.key, id, amount);
        self.send(ix, &[&c.kp()])
    }

    // ── mark_overdue (due-date enforcement) ─────────────────────────────
    fn mark_overdue_ix(&self, caller: &Pubkey, customer: &Pubkey, id: [u8; 16]) -> Instruction {
        Instruction {
            program_id: program_id(),
            accounts: accounts::MarkOverdue {
                caller: *caller,
                customer: *customer,
                customer_credit: credit_pda(customer),
                purchase_record: purchase_pda(customer, &id),
                clock: clock_id(),
            }
            .to_account_metas(None),
            data: instruction::MarkOverdue { purchase_id: id }.data(),
        }
    }
    /// Anyone may call it; defaults to a random keeper wallet.
    fn mark_overdue(&mut self, c: &Actor, id: [u8; 16]) -> Tx {
        let keeper = Keypair::new();
        self.fund_sol(&keeper.pubkey());
        let ix = self.mark_overdue_ix(&keeper.pubkey(), &c.key, id);
        self.send(ix, &[&keeper])
    }

    // ── raw state decoders (state structs are private to the crate) ─────
    fn pool_state(&self) -> PoolState {
        let a = self.svm.get_account(&self.pool).expect("pool missing");
        let d = &a.data;
        assert_eq!(d.len(), 121, "PoolConfig size");
        PoolState {
            admin: Pubkey::try_from(&d[8..40]).unwrap(),
            mint: Pubkey::try_from(&d[40..72]).unwrap(),
            vault: Pubkey::try_from(&d[72..104]).unwrap(),
            period: i64::from_le_bytes(d[104..112].try_into().unwrap()),
            reserve: u64::from_le_bytes(d[112..120].try_into().unwrap()),
        }
    }
    fn credit(&self, c: &Actor) -> CreditState {
        let a = self.svm.get_account(&credit_pda(&c.key)).expect("credit account missing");
        let d = &a.data;
        assert_eq!(d.len(), 61, "CustomerCreditAccount size");
        CreditState {
            owner: Pubkey::try_from(&d[8..40]).unwrap(),
            limit: u64::from_le_bytes(d[40..48].try_into().unwrap()),
            used: u64::from_le_bytes(d[48..56].try_into().unwrap()),
            overdue: u32::from_le_bytes(d[56..60].try_into().unwrap()),
        }
    }
    /// (owner, active)
    fn merchant(&self, m: &Actor) -> Option<(Pubkey, bool)> {
        let a = self.svm.get_account(&merchant_pda(&m.key))?;
        if a.data.len() < 42 {
            return None;
        }
        Some((Pubkey::try_from(&a.data[8..40]).unwrap(), a.data[40] == 1))
    }
    fn purchase(&self, c: &Actor, id: [u8; 16]) -> Option<PurchaseState> {
        let a = self.svm.get_account(&purchase_pda(&c.key, &id))?;
        if a.data.len() < 122 {
            return None;
        }
        let d = &a.data;
        Some(PurchaseState {
            customer: Pubkey::try_from(&d[8..40]).unwrap(),
            merchant: Pubkey::try_from(&d[40..72]).unwrap(),
            id: d[72..88].try_into().unwrap(),
            original: u64::from_le_bytes(d[88..96].try_into().unwrap()),
            outstanding: u64::from_le_bytes(d[96..104].try_into().unwrap()),
            repaid: u64::from_le_bytes(d[104..112].try_into().unwrap()),
            due_at: i64::from_le_bytes(d[112..120].try_into().unwrap()),
            status: d[120],
        })
    }
}

#[derive(Debug, PartialEq, Eq, Clone)]
struct PoolState {
    admin: Pubkey,
    mint: Pubkey,
    vault: Pubkey,
    period: i64,
    reserve: u64,
}
#[derive(Debug, PartialEq, Eq, Clone)]
struct CreditState {
    owner: Pubkey,
    limit: u64,
    used: u64,
    overdue: u32,
}
#[derive(Debug, PartialEq, Eq, Clone)]
struct PurchaseState {
    customer: Pubkey,
    merchant: Pubkey,
    id: [u8; 16],
    original: u64,
    outstanding: u64,
    repaid: u64,
    due_at: i64,
    status: u8,
}

/// Writes a loader-v3 ProgramData account (metadata only: tag 3, slot, Some(authority)).
fn put_program_data(svm: &mut LiteSVM, key: Pubkey, authority: Pubkey) {
    let mut data = Vec::with_capacity(45);
    data.extend_from_slice(&3u32.to_le_bytes()); // UpgradeableLoaderState::ProgramData
    data.extend_from_slice(&0u64.to_le_bytes()); // slot
    data.push(1); // Option::Some
    data.extend_from_slice(authority.as_ref());
    svm.set_account(
        key,
        Account {
            lamports: svm.minimum_balance_for_rent_exemption(data.len()),
            data,
            owner: bnpl_program::BPF_LOADER_UPGRADEABLE_ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn put_mint(svm: &mut LiteSVM, key: Pubkey, auth: Pubkey) {
    let mut data = vec![0u8; Mint::LEN];
    Mint::pack(
        Mint {
            mint_authority: COption::Some(auth),
            supply: 0,
            decimals: 6,
            is_initialized: true,
            freeze_authority: COption::None,
        },
        &mut data,
    )
    .unwrap();
    svm.set_account(
        key,
        Account {
            lamports: svm.minimum_balance_for_rent_exemption(Mint::LEN),
            data,
            owner: spl_token::ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn put_token_state(
    svm: &mut LiteSVM,
    key: Pubkey,
    mint: Pubkey,
    owner: Pubkey,
    amount: u64,
    state: AccountState,
) {
    let mut data = vec![0u8; TokAcc::LEN];
    TokAcc::pack(
        TokAcc {
            mint,
            owner,
            amount,
            delegate: COption::None,
            state,
            is_native: COption::None,
            delegated_amount: 0,
            close_authority: COption::None,
        },
        &mut data,
    )
    .unwrap();
    svm.set_account(
        key,
        Account {
            lamports: svm.minimum_balance_for_rent_exemption(TokAcc::LEN),
            data,
            owner: spl_token::ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}
fn put_token(svm: &mut LiteSVM, key: Pubkey, mint: Pubkey, owner: Pubkey, amount: u64) {
    put_token_state(svm, key, mint, owner, amount, AccountState::Initialized);
}

#[track_caller]
fn ok(r: Tx) {
    if let Err(f) = r {
        panic!("expected success, got: {}", f.text);
    }
}
#[track_caller]
fn fails_with(r: Tx, code: u32) {
    match r {
        Ok(()) => panic!("expected error {code}, but tx succeeded"),
        Err(f) => assert_eq!(f.custom, Some(code), "wrong error: {}", f.text),
    }
}
#[track_caller]
fn fails(r: Tx) {
    assert!(r.is_err(), "expected failure, but tx succeeded");
}

/// Pool with a funded vault, one customer with a limit, one *active* merchant.
struct Scene {
    e: Env,
    cust: Actor,
    merch: Actor,
}
fn scene(vault: u64, limit: u64) -> Scene {
    let mut e = Env::new();
    let lp = e.actor(vault.max(1));
    if vault > 0 {
        ok(e.deposit(&lp, vault));
    }
    let cust = e.actor(1_000_000_000);
    let merch = e.actor(1_000_000_000);
    ok(e.create_credit(&cust));
    ok(e.set_limit(&cust, limit));
    e.onboard_merchant(&merch);
    Scene { e, cust, merch }
}

// SPL token program error: insufficient funds.
const SPL_INSUFFICIENT_FUNDS: u32 = 1;

fn bad_mint_account(e: &mut Env, owner: Pubkey, tokens: u64) -> Pubkey {
    let bad_mint = Pubkey::new_unique();
    put_mint(&mut e.svm, bad_mint, e.admin.pubkey());
    let acct = Pubkey::new_unique();
    put_token(&mut e.svm, acct, bad_mint, owner, tokens);
    acct
}

// ═════════════════════════════ IX-01 initialize_pool ═════════════════════

#[test]
fn tc01_req01_03_pool_stores_admin_mint_vault_period_and_reserve() {
    let e = Env::with_pool(123_456, 777);
    let p = e.pool_state();
    assert_eq!(p.admin, e.admin.pubkey(), "REQ-01");
    assert_eq!(p.mint, e.mint, "REQ-02");
    assert_eq!(p.period, 123_456, "REQ-03");
    assert_eq!(p.reserve, 777);
    assert_eq!(p.vault, get_associated_token_address(&e.pool, &e.mint));
    let v = TokAcc::unpack(&e.svm.get_account(&e.vault).unwrap().data).unwrap();
    assert_eq!((v.mint, v.owner, v.amount), (e.mint, e.pool, 0), "vault is controlled by the pool PDA");
    assert_eq!(e.svm.get_account(&e.pool).unwrap().owner, program_id());
}

#[test]
fn tc02_req19_second_initialization_is_rejected() {
    let mut e = Env::with_pool(PERIOD, 5);
    let other = Keypair::new();
    e.fund_sol(&other.pubkey());
    let ix = e.init_pool_ix(&other.pubkey(), e.mint, 1, 0);
    // a non-authority is stopped by the authority check before the handler runs
    fails_with(e.send(ix, &[&other]), UNAUTHORIZED_POOL_INITIALIZATION);
    fails_with(e.init_pool_as_admin(PERIOD, 5), POOL_ALREADY_INITIALIZED);
    let p = e.pool_state();
    assert_eq!((p.admin, p.period, p.reserve), (e.admin.pubkey(), PERIOD, 5), "pool untouched");
}

#[test]
fn init_rejects_a_zero_or_negative_repayment_period_and_leaves_nothing_behind() {
    let mut e = Env::bare();
    fails_with(e.init_pool_as_admin(0, 0), INVALID_REPAYMENT_PERIOD);
    fails_with(e.init_pool_as_admin(-1, 0), INVALID_REPAYMENT_PERIOD);
    fails_with(e.init_pool_as_admin(i64::MIN, 0), INVALID_REPAYMENT_PERIOD);
    assert!(e.svm.get_account(&e.pool).is_none(), "failed init must not create the pool");
    ok(e.init_pool_as_admin(1, 0)); // minimum valid period
}

#[test]
fn init_survives_someone_pre_creating_the_vault_ata() {
    // Anyone can create the pool PDA's associated token account before the pool
    // exists. With a plain `init` that would block initialization forever.
    let mut e = Env::bare();
    put_token(&mut e.svm, e.vault, e.mint, e.pool, 0);
    ok(e.init_pool_as_admin(PERIOD, 0));
    assert_eq!(e.pool_state().vault, e.vault);
}

#[test]
fn init_rejects_a_settlement_mint_that_is_not_a_mint() {
    let mut e = Env::bare();
    let not_a_mint = e.actor(0).ata; // a token account
    let ix = e.init_pool_ix(&e.admin.pubkey(), not_a_mint, PERIOD, 0);
    let admin = e.admin.insecure_clone();
    fails(e.send(ix, &[&admin]));
    assert!(e.svm.get_account(&e.pool).is_none());
}

#[test]
fn init_rejects_a_random_caller_and_creates_nothing() {
    let mut e = Env::bare();
    let rando = Keypair::new();
    e.fund_sol(&rando.pubkey());
    let ix = e.init_pool_ix(&rando.pubkey(), e.mint, PERIOD, 0);
    fails_with(e.send(ix, &[&rando]), UNAUTHORIZED_POOL_INITIALIZATION);
    assert!(e.svm.get_account(&e.pool).is_none(), "a rejected init must not create the pool");
    // the real authority can still initialize afterwards
    ok(e.init_pool_as_admin(PERIOD, 0));
    assert_eq!(e.pool_state().admin, e.admin.pubkey());
}

#[test]
fn init_rejects_a_fake_program_data_account() {
    // A stranger fabricates a ProgramData-shaped account naming themselves as authority.
    // The PDA seeds constraint must refuse it.
    let mut e = Env::bare();
    let rando = Keypair::new();
    e.fund_sol(&rando.pubkey());
    let fake = Pubkey::new_unique();
    put_program_data(&mut e.svm, fake, rando.pubkey());
    let mut ix = e.init_pool_ix(&rando.pubkey(), e.mint, PERIOD, 0);
    let last = ix.accounts.len() - 1;
    ix.accounts[last].pubkey = fake;
    fails_with(e.send(ix, &[&rando]), CONSTRAINT_SEEDS);
    assert!(e.svm.get_account(&e.pool).is_none());
}

// ═════════════════════ IX-02 create_customer_credit / IX-03 ══════════════

#[test]
fn tc03_req04_05_credit_account_has_owner_and_zero_used_credit() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    assert_eq!(e.credit(&c), CreditState { owner: c.key, limit: 0, used: 0, overdue: 0 });
}

#[test]
fn tc04_req20_customer_cannot_create_an_account_for_another_wallet() {
    let mut e = Env::new();
    let victim = e.actor(0);
    let attacker = e.actor(0);
    let mut ix = Instruction {
        program_id: program_id(),
        accounts: accounts::CreateCustomerCredit {
            customer: attacker.key,
            customer_credit: credit_pda(&attacker.key),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
        data: instruction::CreateCustomerCredit {}.data(),
    };
    ix.accounts[1].pubkey = credit_pda(&victim.key); // customer_credit
    fails_with(e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
    assert!(e.svm.get_account(&credit_pda(&victim.key)).is_none());
}

#[test]
fn credit_account_cannot_be_created_twice() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    ok(e.set_limit(&c, 500));
    fails_with(e.create_credit(&c), CUSTOMER_ACCOUNT_ALREADY_EXISTS);
    assert_eq!(e.credit(&c).limit, 500, "existing account must not be reset");
}

#[test]
fn tc05_req06_admin_sets_and_changes_the_limit() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    for l in [100, 5, 0, u64::MAX, 1] {
        ok(e.set_limit(&c, l));
        assert_eq!(e.credit(&c).limit, l);
    }
}

#[test]
fn tc06_req21_only_the_admin_changes_limits() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    // the customer tries to raise their own limit
    let ix = e.set_limit_ix(&c.key, &c.key, 1_000_000);
    fails_with(e.send(ix, &[&c.kp()]), UNAUTHORIZED_CREDIT_LIMIT_UPDATE);
    assert_eq!(e.credit(&c).limit, 0);
}

#[test]
fn tc31_req06_32_limit_cannot_drop_below_used_credit_but_may_equal_it() {
    let mut s = scene(10_000, 1_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 600));
    fails_with(s.e.set_limit(&s.cust, 599), CREDIT_LIMIT_BELOW_USED_CREDIT);
    let c = s.e.credit(&s.cust);
    assert_eq!((c.limit, c.used), (1_000, 600), "failed update must change nothing");
    ok(s.e.set_limit(&s.cust, 600));
    assert_eq!(s.e.credit(&s.cust).limit, 600);
}

#[test]
fn set_limit_for_a_customer_without_an_account_fails() {
    let mut e = Env::new();
    let c = e.actor(0);
    fails_with(e.set_limit(&c, 10), ACCOUNT_NOT_INITIALIZED);
}

// ═════════════════════ IX-04 merchants (self-register + admin approval) ══

#[test]
fn tc07_req07_merchant_registers_with_their_own_wallet_and_starts_inactive() {
    let mut e = Env::new();
    let m = e.actor(0);
    ok(e.register_merchant(&m));
    assert_eq!(e.merchant(&m), Some((m.key, false)));
}

#[test]
fn tc08_req22_a_wallet_cannot_register_a_merchant_for_someone_else() {
    let mut e = Env::new();
    let victim = e.actor(0);
    let attacker = e.actor(0);
    let mut ix = Instruction {
        program_id: program_id(),
        accounts: accounts::RegisterMerchant {
            merchant: attacker.key,
            merchant_account: merchant_pda(&attacker.key),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
        data: instruction::RegisterMerchant {}.data(),
    };
    ix.accounts[1].pubkey = merchant_pda(&victim.key); // merchant_account
    fails_with(e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
    assert!(e.merchant(&victim).is_none());
}

#[test]
fn merchant_cannot_register_twice_or_reset_their_status() {
    let mut e = Env::new();
    let m = e.actor(0);
    e.onboard_merchant(&m);
    fails_with(e.register_merchant(&m), MERCHANT_ACCOUNT_ALREADY_EXISTS);
    assert_eq!(e.merchant(&m), Some((m.key, true)), "re-registering must not deactivate");
}

#[test]
fn only_the_admin_activates_or_deactivates_a_merchant() {
    let mut e = Env::new();
    let m = e.actor(0);
    ok(e.register_merchant(&m));
    // the merchant tries to approve themselves
    let ix = e.set_active_ix(&m.key, &m.key, true);
    fails_with(e.send(ix, &[&m.kp()]), UNAUTHORIZED_MERCHANT_UPDATE);
    assert_eq!(e.merchant(&m), Some((m.key, false)));
    ok(e.set_active(&m, true));
    assert_eq!(e.merchant(&m), Some((m.key, true)));
    ok(e.set_active(&m, false));
    assert_eq!(e.merchant(&m), Some((m.key, false)));
}

#[test]
fn activating_an_unregistered_merchant_fails() {
    let mut e = Env::new();
    let m = e.actor(0);
    fails_with(e.set_active(&m, true), ACCOUNT_NOT_INITIALIZED);
}

#[test]
fn deactivating_a_merchant_blocks_new_sales_but_not_repayment_of_old_ones() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    ok(s.e.set_active(&s.merch, false));
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(2), 100), MERCHANT_NOT_REGISTERED);
    ok(s.e.repay(&s.cust, pid(1), 1_000)); // existing debt is unaffected
    ok(s.e.set_active(&s.merch, true));
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 100));
}

#[test]
fn set_merchant_active_is_idempotent_and_needs_the_matching_merchant_pda() {
    let mut e = Env::new();
    let a = e.actor(0);
    let b = e.actor(0);
    ok(e.register_merchant(&a));
    ok(e.register_merchant(&b));
    ok(e.set_active(&a, true));
    ok(e.set_active(&a, true));
    assert_eq!(e.merchant(&a), Some((a.key, true)));
    // wallet a with merchant b's account: the seeds check refuses it and b is untouched
    let mut ix = e.set_active_ix(&e.admin.pubkey(), &a.key, true);
    ix.accounts[3].pubkey = merchant_pda(&b.key);
    let admin = e.admin.insecure_clone();
    fails_with(e.send(ix, &[&admin]), CONSTRAINT_SEEDS);
    assert_eq!(e.merchant(&b), Some((b.key, false)));
}

#[test]
fn mark_overdue_cannot_mix_one_customers_credit_with_anothers_purchase() {
    let mut s = scene(10_000, 5_000);
    let other = s.e.actor(1_000_000);
    ok(s.e.create_credit(&other));
    ok(s.e.set_limit(&other, 5_000));
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    s.e.set_clock(T0 + PERIOD + 1);
    let keeper = Keypair::new();
    s.e.fund_sol(&keeper.pubkey());
    // other's credit counter paired with cust's purchase record
    let mut ix = s.e.mark_overdue_ix(&keeper.pubkey(), &other.key, pid(1));
    ix.accounts[3].pubkey = purchase_pda(&s.cust.key, &pid(1));
    fails_with(s.e.send(ix, &[&keeper]), CONSTRAINT_SEEDS);
    assert_eq!(s.e.purchase(&s.cust, pid(1)).unwrap().status, ST_OUTSTANDING);
    assert_eq!(s.e.credit(&other).overdue, 0);
    assert_eq!(s.e.credit(&s.cust).overdue, 0);
}

#[test]
fn self_dealing_customer_cannot_cash_out_their_limit() {
    // Regression for the review finding: a customer registers their own wallet as a
    // "merchant" and buys from themselves. Registration alone no longer works.
    let mut e = Env::new();
    let lp = e.actor(1_000_000);
    ok(e.deposit(&lp, 1_000_000));
    let attacker = e.actor(0);
    ok(e.create_credit(&attacker));
    ok(e.set_limit(&attacker, 400_000));
    ok(e.register_merchant(&attacker)); // allowed by REQ-22 ...
    fails_with(e.authorize(&attacker, &attacker, pid(1), 400_000), MERCHANT_NOT_REGISTERED); // ... but inert
    assert_eq!(e.vault_balance(), 1_000_000);
    assert_eq!(e.token_balance(&attacker.ata), 0);
}

// ═════════════════════════ IX-05 liquidity ═══════════════════════════════

#[test]
fn tc09_req08_deposit_increases_the_vault_balance() {
    let mut e = Env::new();
    let p = e.actor(1_000);
    ok(e.deposit(&p, 400));
    assert_eq!((e.vault_balance(), e.token_balance(&p.ata)), (400, 600));
    ok(e.deposit(&p, 600));
    assert_eq!((e.vault_balance(), e.token_balance(&p.ata)), (1_000, 0));
}

#[test]
fn deposit_zero_or_more_than_owned_fails() {
    let mut e = Env::new();
    let p = e.actor(100);
    fails_with(e.deposit(&p, 0), INVALID_LIQUIDITY_AMOUNT);
    fails_with(e.deposit(&p, 101), SPL_INSUFFICIENT_FUNDS);
    assert_eq!(e.vault_balance(), 0);
}

#[test]
fn tc33_req42_deposit_with_wrong_owner_mint_or_vault_is_refused() {
    let mut e = Env::new();
    let thief = e.actor(0);
    let victim = e.actor(500);
    // someone else's token account
    let mut ix = e.deposit_ix(&thief, 100);
    ix.accounts[3].pubkey = victim.ata; // provider_token_account
    fails_with(e.send(ix, &[&thief.kp()]), INVALID_TOKEN_ACCOUNT);
    // wrong mint
    let mut wrong = thief.clone();
    wrong.ata = bad_mint_account(&mut e, thief.key, 100);
    fails_with(e.deposit(&wrong, 10), INVALID_TOKEN_ACCOUNT);
    // fake vault
    let fake = Pubkey::new_unique();
    put_token(&mut e.svm, fake, e.mint, thief.key, 0);
    let mut ix = e.deposit_ix(&thief, 10);
    ix.accounts[2].pubkey = fake; // vault_token_account
    fails_with(e.send(ix, &[&thief.kp()]), INVALID_TOKEN_ACCOUNT);
    assert_eq!((e.vault_balance(), e.token_balance(&victim.ata)), (0, 500), "vault unchanged");
}

#[test]
fn tc10_req40_only_the_admin_withdraws() {
    let mut e = Env::new();
    let p = e.actor(1_000);
    ok(e.deposit(&p, 1_000));
    let thief = e.actor(0);
    let ix = e.withdraw_ix(&thief.key, thief.ata, 1);
    fails_with(e.send(ix, &[&thief.kp()]), UNAUTHORIZED_LIQUIDITY_WITHDRAWAL);
    // not even the depositor can take their own money back
    let ix = e.withdraw_ix(&p.key, p.ata, 1);
    fails_with(e.send(ix, &[&p.kp()]), UNAUTHORIZED_LIQUIDITY_WITHDRAWAL);
    assert_eq!(e.vault_balance(), 1_000);
}

#[test]
fn tc11_tc29_req31_withdrawals_respect_the_minimum_reserve() {
    let mut e = Env::with_pool(PERIOD, 300);
    let p = e.actor(1_000);
    ok(e.deposit(&p, 1_000));
    let dest = e.admin_ata();
    fails_with(e.withdraw(dest, 701), INSUFFICIENT_WITHDRAWABLE_LIQUIDITY); // 1_000 - 300 = 700
    ok(e.withdraw(dest, 700)); // exactly the withdrawable amount
    assert_eq!((e.vault_balance(), e.token_balance(&dest)), (300, 700));
    fails_with(e.withdraw(dest, 1), INSUFFICIENT_WITHDRAWABLE_LIQUIDITY);
    assert!(e.vault_balance() >= e.pool_state().reserve, "vault keeps the reserve");
}

#[test]
fn withdraw_zero_fails_and_a_reserve_above_the_vault_blocks_everything() {
    let mut e = Env::with_pool(PERIOD, 5_000);
    let p = e.actor(1_000);
    ok(e.deposit(&p, 1_000));
    let dest = e.admin_ata();
    fails_with(e.withdraw(dest, 0), INVALID_LIQUIDITY_AMOUNT);
    // vault (1_000) < reserve (5_000): withdrawable is 0, not an underflow
    fails_with(e.withdraw(dest, 1), INSUFFICIENT_WITHDRAWABLE_LIQUIDITY);
    fails_with(e.withdraw(dest, 1_000), INSUFFICIENT_WITHDRAWABLE_LIQUIDITY);
}

#[test]
fn withdraw_with_no_reserve_can_empty_the_vault() {
    let mut e = Env::new();
    let p = e.actor(1_000);
    ok(e.deposit(&p, 1_000));
    let dest = e.admin_ata();
    ok(e.withdraw(dest, 1_000));
    assert_eq!((e.vault_balance(), e.token_balance(&dest)), (0, 1_000));
}

#[test]
fn tc33_req42_withdraw_to_wrong_owner_or_mint_is_refused() {
    let mut e = Env::new();
    let p = e.actor(1_000);
    ok(e.deposit(&p, 1_000));
    let other = e.actor(0); // not the admin
    fails_with(e.withdraw(other.ata, 10), INVALID_TOKEN_ACCOUNT);
    let admin_key = e.admin.pubkey();
    let wrong_mint = bad_mint_account(&mut e, admin_key, 0);
    fails_with(e.withdraw(wrong_mint, 10), INVALID_TOKEN_ACCOUNT);
    assert_eq!(e.vault_balance(), 1_000);
}

// ═══════════════════════ IX-06 authorize_purchase ════════════════════════

#[test]
fn tc12_req09_14_valid_purchase_pays_the_merchant_and_records_the_debt() {
    let mut s = scene(10_000, 5_000);
    s.e.set_clock(T0);
    let m_before = s.e.token_balance(&s.merch.ata);
    ok(s.e.authorize(&s.cust, &s.merch, pid(42), 1_234));
    assert_eq!(s.e.token_balance(&s.merch.ata), m_before + 1_234, "REQ-09 merchant paid");
    assert_eq!(s.e.vault_balance(), 10_000 - 1_234);
    let p = s.e.purchase(&s.cust, pid(42)).expect("REQ-10 record created");
    assert_eq!(p.customer, s.cust.key);
    assert_eq!(p.merchant, s.merch.key);
    assert_eq!(p.id, pid(42));
    assert_eq!(p.original, 1_234, "REQ-11");
    assert_eq!(p.outstanding, 1_234, "REQ-12");
    assert_eq!(p.repaid, 0);
    assert_eq!(p.status, ST_OUTSTANDING);
    assert_eq!(p.due_at, T0 + PERIOD, "REQ-13");
    assert_eq!(s.e.credit(&s.cust).used, 1_234, "REQ-14");
}

#[test]
fn tc28_req13_due_date_is_the_transaction_time_plus_the_pool_period() {
    let mut e = Env::with_pool(3_600, 0);
    let lp = e.actor(10_000);
    ok(e.deposit(&lp, 10_000));
    let c = e.actor(0);
    let m = e.actor(0);
    ok(e.create_credit(&c));
    ok(e.set_limit(&c, 10_000));
    e.onboard_merchant(&m);
    for (i, t) in [T0, T0 + 5, T0 + 1_000_000].into_iter().enumerate() {
        e.set_clock(t);
        ok(e.authorize(&c, &m, pid(i as u64), 10));
        assert_eq!(e.purchase(&c, pid(i as u64)).unwrap().due_at, t + 3_600);
    }
}

#[test]
fn tc13_req23_another_wallet_cannot_authorize_against_my_credit_account() {
    let mut s = scene(10_000, 5_000);
    let attacker = s.e.actor(0);
    ok(s.e.create_credit(&attacker));
    // attacker signs as `customer` but points at the victim's credit account
    let mut ix = s.e.authorize_ix(&attacker, &s.merch, pid(1), 100);
    ix.accounts[2].pubkey = credit_pda(&s.cust.key); // customer_credit
    fails_with(s.e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 10_000);
}

#[test]
fn tc14_req25_zero_value_purchase_is_refused() {
    let mut s = scene(10_000, 5_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(1), 0), INVALID_PURCHASE_AMOUNT);
    assert!(s.e.purchase(&s.cust, pid(1)).is_none());
}

#[test]
fn tc15_req26_purchase_above_available_credit_is_refused() {
    let mut s = scene(10_000, 1_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(1), 1_001), CREDIT_LIMIT_EXCEEDED);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000)); // exactly the limit
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(2), 1), CREDIT_LIMIT_EXCEEDED);
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
}

#[test]
fn a_customer_without_a_limit_cannot_buy() {
    let mut e = Env::new();
    let lp = e.actor(1_000);
    ok(e.deposit(&lp, 1_000));
    let (c, m) = (e.actor(0), e.actor(0));
    ok(e.create_credit(&c));
    e.onboard_merchant(&m);
    fails_with(e.authorize(&c, &m, pid(1), 1), CREDIT_LIMIT_EXCEEDED);
}

#[test]
fn tc16_req27_purchase_with_insufficient_vault_liquidity_is_refused_and_rolled_back() {
    let mut s = scene(500, 5_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(1), 501), INSUFFICIENT_VAULT_LIQUIDITY);
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert!(s.e.purchase(&s.cust, pid(1)).is_none());
    assert_eq!(s.e.vault_balance(), 500);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 500)); // exactly the vault balance
    assert_eq!(s.e.vault_balance(), 0);
}

#[test]
fn tc17_req28_unregistered_or_inactive_merchant_is_refused() {
    let mut s = scene(10_000, 5_000);
    // never registered
    let stranger = s.e.actor(0);
    fails_with(s.e.authorize(&s.cust, &stranger, pid(1), 100), MERCHANT_NOT_REGISTERED);
    // registered but not yet approved
    let pending = s.e.actor(0);
    ok(s.e.register_merchant(&pending));
    fails_with(s.e.authorize(&s.cust, &pending, pid(1), 100), MERCHANT_NOT_REGISTERED);
    ok(s.e.set_active(&pending, true));
    ok(s.e.authorize(&s.cust, &pending, pid(1), 100));
    // deactivated again
    ok(s.e.set_active(&pending, false));
    fails_with(s.e.authorize(&s.cust, &pending, pid(2), 100), MERCHANT_NOT_REGISTERED);
    assert_eq!(s.e.credit(&s.cust).used, 100);
}

#[test]
fn a_merchant_cannot_borrow_another_merchants_registration() {
    let mut s = scene(10_000, 5_000);
    let rogue = s.e.actor(0);
    // rogue is the paid wallet/token account, but names the real merchant's PDA
    let mut ix = s.e.authorize_ix(&s.cust, &rogue, pid(1), 100);
    ix.accounts[4].pubkey = merchant_pda(&s.merch.key); // merchant_account
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_SEEDS);
    assert_eq!(s.e.token_balance(&rogue.ata), 0);
}

#[test]
fn tc18_tc19_req35_37_a_failing_settlement_rolls_back_everything() {
    let mut s = scene(10_000, 5_000);
    // a frozen merchant token account makes the final token transfer fail
    let bal = s.e.token_balance(&s.merch.ata);
    put_token_state(&mut s.e.svm, s.merch.ata, s.e.mint, s.merch.key, bal, AccountState::Frozen);
    fails(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    assert!(s.e.purchase(&s.cust, pid(1)).is_none(), "REQ-36: no record without settlement");
    assert_eq!(s.e.credit(&s.cust).used, 0, "REQ-37: no used credit without settlement");
    assert_eq!(s.e.vault_balance(), 10_000, "REQ-35: no tokens moved");
    // once the account works again, the same purchase id succeeds
    put_token(&mut s.e.svm, s.merch.ata, s.e.mint, s.merch.key, bal);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
}

#[test]
fn tc32_req41_a_purchase_id_cannot_be_used_twice_by_the_same_customer() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(7), 100));
    let (vault, merch_bal) = (s.e.vault_balance(), s.e.token_balance(&s.merch.ata));
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(7), 100), DUPLICATE_PURCHASE);
    assert_eq!((s.e.vault_balance(), s.e.token_balance(&s.merch.ata)), (vault, merch_bal), "no tokens moved");
    assert_eq!(s.e.credit(&s.cust).used, 100);
    assert_eq!(s.e.purchase(&s.cust, pid(7)).unwrap().original, 100, "original record untouched");
    // another customer may use the same id
    let c2 = s.e.actor(0);
    ok(s.e.create_credit(&c2));
    ok(s.e.set_limit(&c2, 500));
    ok(s.e.authorize(&c2, &s.merch, pid(7), 50));
    // a refused attempt does not burn its id
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(9), 99_999), CREDIT_LIMIT_EXCEEDED);
    ok(s.e.authorize(&s.cust, &s.merch, pid(9), 10));
}

#[test]
fn tc34_req43_merchant_token_account_with_wrong_owner_or_mint_is_refused() {
    let mut s = scene(10_000, 5_000);
    let other = s.e.actor(0);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, pid(1), 100);
    ix.accounts[7].pubkey = other.ata; // merchant_token_account owned by someone else
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_SETTLEMENT_ACCOUNT);
    let wrong_mint = bad_mint_account(&mut s.e, s.merch.key, 0);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, pid(1), 100);
    ix.accounts[7].pubkey = wrong_mint;
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_SETTLEMENT_ACCOUNT);
    // the vault is not an acceptable settlement destination either
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, pid(1), 100);
    ix.accounts[7].pubkey = s.e.vault;
    // refused even earlier, by Anchor's duplicate-mutable-account guard
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_DUPLICATE_MUTABLE);
    assert_eq!((s.e.vault_balance(), s.e.credit(&s.cust).used), (10_000, 0));
}

#[test]
fn authorize_rejects_a_fake_vault_and_a_fake_mint() {
    let mut s = scene(10_000, 5_000);
    let fake = Pubkey::new_unique();
    put_token(&mut s.e.svm, fake, s.e.mint, s.cust.key, 1_000_000);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, pid(1), 100);
    ix.accounts[6].pubkey = fake; // vault_token_account
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_TOKEN_ACCOUNT);
    let bad_mint = Pubkey::new_unique();
    put_mint(&mut s.e.svm, bad_mint, s.cust.key);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, pid(1), 100);
    ix.accounts[8].pubkey = bad_mint; // settlement_mint
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_TOKEN_ACCOUNT);
}

#[test]
fn tc27_req39_time_overflow_is_caught_without_corrupting_state() {
    let mut e = Env::with_pool(i64::MAX, 0);
    let lp = e.actor(1_000);
    ok(e.deposit(&lp, 1_000));
    let (c, m) = (e.actor(0), e.actor(0));
    ok(e.create_credit(&c));
    ok(e.set_limit(&c, 1_000));
    e.onboard_merchant(&m);
    fails_with(e.authorize(&c, &m, pid(1), 10), MATH_OVERFLOW); // T0 + i64::MAX
    assert_eq!((e.credit(&c).used, e.vault_balance()), (0, 1_000));
    assert!(e.purchase(&c, pid(1)).is_none());
}

#[test]
fn tc27_req39_extreme_amounts_do_not_corrupt_state() {
    let mut e = Env::new();
    let whale = e.actor(u64::MAX);
    ok(e.deposit(&whale, u64::MAX));
    let (c, m) = (e.actor(0), e.actor(0));
    ok(e.create_credit(&c));
    ok(e.set_limit(&c, u64::MAX));
    e.onboard_merchant(&m);
    ok(e.authorize(&c, &m, pid(1), u64::MAX)); // the whole vault, the whole limit
    assert_eq!((e.credit(&c).used, e.vault_balance(), e.token_balance(&m.ata)), (u64::MAX, 0, u64::MAX));
    fails_with(e.authorize(&c, &m, pid(2), 1), CREDIT_LIMIT_EXCEEDED);
    fails_with(e.set_limit(&c, u64::MAX - 1), CREDIT_LIMIT_BELOW_USED_CREDIT);
    assert_eq!(e.purchase(&c, pid(1)).unwrap().outstanding, u64::MAX);
}

// ═══════════════════════════ IX-07 repay_purchase ════════════════════════

#[test]
fn tc20_tc21_req15_18_partial_then_full_repayment() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    let c_before = s.e.token_balance(&s.cust.ata);
    ok(s.e.repay(&s.cust, pid(1), 400));
    let p = s.e.purchase(&s.cust, pid(1)).unwrap();
    assert_eq!((p.outstanding, p.repaid, p.status), (600, 400, ST_OUTSTANDING), "REQ-16");
    assert_eq!(s.e.credit(&s.cust).used, 600, "REQ-18");
    assert_eq!(s.e.token_balance(&s.cust.ata), c_before - 400);
    assert_eq!(s.e.vault_balance(), 9_000 + 400, "REQ-15");

    ok(s.e.repay(&s.cust, pid(1), 600));
    let p = s.e.purchase(&s.cust, pid(1)).unwrap();
    assert_eq!((p.outstanding, p.repaid, p.status), (0, 1_000, ST_REPAID), "REQ-17");
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 10_000);
    assert_eq!(p.original, 1_000, "original amount never changes");
}

#[test]
fn tc22_req24_38_another_wallet_cannot_repay_or_change_my_debt() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    let attacker = s.e.actor(1_000_000);
    ok(s.e.create_credit(&attacker));
    // signs as themselves but names the victim's credit + purchase accounts
    let ix = s.e.repay_ix(&attacker, &s.cust.key, pid(1), 100);
    fails_with(s.e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
    // uses their own credit account, but the victim's purchase
    let mut ix = s.e.repay_ix(&attacker, &attacker.key, pid(1), 100);
    ix.accounts[3].pubkey = purchase_pda(&s.cust.key, &pid(1)); // purchase_record
    fails_with(s.e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
    // the attacker has no purchase with that id at all
    fails_with(s.e.repay(&attacker, pid(1), 100), ACCOUNT_NOT_INITIALIZED);
    let p = s.e.purchase(&s.cust, pid(1)).unwrap();
    assert_eq!((p.outstanding, p.repaid), (1_000, 0), "debt unchanged");
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
}

#[test]
fn tc23_tc24_req29_30_repayment_amount_bounds() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    fails_with(s.e.repay(&s.cust, pid(1), 0), INVALID_REPAYMENT_AMOUNT);
    fails_with(s.e.repay(&s.cust, pid(1), 1_001), REPAYMENT_EXCEEDS_DEBT);
    fails_with(s.e.repay(&s.cust, pid(1), u64::MAX), REPAYMENT_EXCEEDS_DEBT);
    assert_eq!(s.e.purchase(&s.cust, pid(1)).unwrap().repaid, 0);
    ok(s.e.repay(&s.cust, pid(1), 1_000));
    // a settled purchase has no debt left to repay
    fails_with(s.e.repay(&s.cust, pid(1), 1), REPAYMENT_EXCEEDS_DEBT);
    assert_eq!(s.e.credit(&s.cust).used, 0);
}

#[test]
fn repay_needs_funds() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 3_000));
    let sink = s.e.actor(0);
    let ix = anchor_spl::token::spl_token::instruction::transfer(
        &spl_token::ID, &s.cust.ata, &sink.ata, &s.cust.key, &[], 1_000_000_000,
    )
    .unwrap();
    ok(s.e.send(ix, &[&s.cust.kp()]));
    fails_with(s.e.repay(&s.cust, pid(1), 1), SPL_INSUFFICIENT_FUNDS);
    assert_eq!(s.e.purchase(&s.cust, pid(1)).unwrap().repaid, 0);
}

#[test]
fn tc35_req44_repayment_from_a_token_account_with_wrong_owner_or_mint_is_refused() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    let victim = s.e.actor(9_999);
    let mut ix = s.e.repay_ix(&s.cust, &s.cust.key, pid(1), 100);
    ix.accounts[4].pubkey = victim.ata; // customer_token_account
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_CUSTOMER_TOKEN_ACCOUNT);
    let wrong_mint = bad_mint_account(&mut s.e, s.cust.key, 1_000);
    let mut ix = s.e.repay_ix(&s.cust, &s.cust.key, pid(1), 100);
    ix.accounts[4].pubkey = wrong_mint;
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_CUSTOMER_TOKEN_ACCOUNT);
    assert_eq!(s.e.token_balance(&victim.ata), 9_999);
    assert_eq!(s.e.purchase(&s.cust, pid(1)).unwrap().outstanding, 1_000);
}

#[test]
fn repay_into_a_fake_vault_is_refused() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    let fake = Pubkey::new_unique();
    put_token(&mut s.e.svm, fake, s.e.mint, s.cust.key, 0);
    let mut ix = s.e.repay_ix(&s.cust, &s.cust.key, pid(1), 100);
    ix.accounts[5].pubkey = fake; // vault_token_account
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_TOKEN_ACCOUNT);
}

#[test]
fn tc25_tc26_req32_34_limits_and_debt_stay_in_bounds_over_many_operations() {
    let mut s = scene(1_000_000, 1_000);
    let mut open: Vec<(u64, u64)> = vec![]; // (id, original)
    for i in 0..40u64 {
        let amt = 1 + (i * 37) % 300;
        match s.e.authorize(&s.cust, &s.merch, pid(i), amt) {
            Ok(()) => open.push((i, amt)),
            Err(f) => assert_eq!(f.custom, Some(CREDIT_LIMIT_EXCEEDED)),
        }
        let c = s.e.credit(&s.cust);
        assert!(c.used <= c.limit, "REQ-32");
        if i % 3 == 0 {
            if let Some(&(id, orig)) = open.first() {
                let p = s.e.purchase(&s.cust, pid(id)).unwrap();
                let pay = (p.outstanding / 2).max(1).min(p.outstanding);
                if p.outstanding > 0 {
                    ok(s.e.repay(&s.cust, pid(id), pay));
                    let q = s.e.purchase(&s.cust, pid(id)).unwrap();
                    assert!(q.outstanding <= orig, "REQ-33");
                    assert_eq!(q.outstanding + q.repaid, orig, "REQ-34: no underflow, books balance");
                }
            }
        }
    }
    let sum: u64 = open
        .iter()
        .map(|&(id, _)| s.e.purchase(&s.cust, pid(id)).unwrap().outstanding)
        .sum();
    assert_eq!(s.e.credit(&s.cust).used, sum);
}

#[test]
fn tc30_req08_27_deposits_and_purchases_keep_the_vault_consistent() {
    let mut s = scene(2_000, 10_000);
    let provider = s.e.actor(700);
    let total = |s: &Scene, p: &Actor| {
        s.e.vault_balance()
            + s.e.token_balance(&s.merch.ata)
            + s.e.token_balance(&s.cust.ata)
            + s.e.token_balance(&p.ata)
    };
    let before = total(&s, &provider);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_500)); // vault 500
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(2), 501), INSUFFICIENT_VAULT_LIQUIDITY);
    ok(s.e.deposit(&provider, 700)); // vault 1_200
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 501)); // now fits
    assert_eq!(s.e.vault_balance(), 1_200 - 501);
    assert_eq!(total(&s, &provider), before, "tokens are conserved");
}

#[test]
fn many_purchases_share_one_limit_and_customers_are_isolated() {
    let mut s = scene(1_000_000, 1_000);
    let c2 = s.e.actor(1_000_000);
    ok(s.e.create_credit(&c2));
    ok(s.e.set_limit(&c2, 500));
    for i in 0..10u64 {
        ok(s.e.authorize(&s.cust, &s.merch, pid(i), 100));
    }
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(99), 1), CREDIT_LIMIT_EXCEEDED);
    ok(s.e.authorize(&c2, &s.merch, pid(0), 500)); // same id as customer 1's: independent
    for i in 0..10u64 {
        ok(s.e.repay(&s.cust, pid(i), 100));
    }
    assert_eq!((s.e.credit(&s.cust).used, s.e.credit(&c2).used), (0, 500));
}

// ═════════ due-date enforcement (addition to the spec: mark_overdue) ═════════

#[test]
fn due_date_overdue_flag_only_applies_strictly_after_the_due_date() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    let due = T0 + PERIOD;
    s.e.set_clock(due - 1);
    fails_with(s.e.mark_overdue(&s.cust, pid(1)), PURCHASE_NOT_OVERDUE);
    s.e.set_clock(due); // due on this very second: still on time
    fails_with(s.e.mark_overdue(&s.cust, pid(1)), PURCHASE_NOT_OVERDUE);
    s.e.set_clock(due + 1);
    ok(s.e.mark_overdue(&s.cust, pid(1)));
    assert_eq!(s.e.purchase(&s.cust, pid(1)).unwrap().status, ST_OVERDUE);
    assert_eq!(s.e.credit(&s.cust).overdue, 1);
    // flagging twice does not double count
    fails_with(s.e.mark_overdue(&s.cust, pid(1)), PURCHASE_NOT_OUTSTANDING);
    assert_eq!(s.e.credit(&s.cust).overdue, 1);
}

#[test]
fn due_date_overdue_customer_cannot_borrow_more_but_others_can() {
    let mut s = scene(10_000, 5_000);
    let other = s.e.actor(1_000_000);
    ok(s.e.create_credit(&other));
    ok(s.e.set_limit(&other, 5_000));
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    s.e.set_clock(T0 + PERIOD + 1);
    ok(s.e.mark_overdue(&s.cust, pid(1)));
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(2), 1), CUSTOMER_HAS_OVERDUE_PURCHASE);
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
    ok(s.e.authorize(&other, &s.merch, pid(1), 100)); // unaffected
}

#[test]
fn due_date_unflagged_overdue_debt_does_not_block_until_someone_flags_it() {
    // Enforcement is flag-driven: the chain cannot scan purchases, so a keeper
    // (backend, admin, anyone) must call mark_overdue. This pins that behaviour.
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    s.e.set_clock(T0 + PERIOD * 10);
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 1)); // not flagged yet
    ok(s.e.mark_overdue(&s.cust, pid(1)));
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(3), 1), CUSTOMER_HAS_OVERDUE_PURCHASE);
}

#[test]
fn due_date_repayment_is_always_allowed_and_a_full_repayment_clears_the_flag() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 1_000));
    s.e.set_clock(T0 + PERIOD + 1);
    ok(s.e.mark_overdue(&s.cust, pid(1)));
    ok(s.e.repay(&s.cust, pid(1), 400)); // late payment is accepted
    let p = s.e.purchase(&s.cust, pid(1)).unwrap();
    assert_eq!((p.outstanding, p.status), (600, ST_OVERDUE), "partial payment keeps it overdue");
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(2), 1), CUSTOMER_HAS_OVERDUE_PURCHASE);
    ok(s.e.repay(&s.cust, pid(1), 600));
    let p = s.e.purchase(&s.cust, pid(1)).unwrap();
    assert_eq!((p.outstanding, p.status), (0, ST_REPAID));
    assert_eq!(s.e.credit(&s.cust).overdue, 0);
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 100)); // borrowing is open again
}

#[test]
fn due_date_each_overdue_purchase_must_be_cleared_separately() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 100));
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 200));
    s.e.set_clock(T0 + PERIOD + 1);
    ok(s.e.mark_overdue(&s.cust, pid(1)));
    ok(s.e.mark_overdue(&s.cust, pid(2)));
    assert_eq!(s.e.credit(&s.cust).overdue, 2);
    ok(s.e.repay(&s.cust, pid(1), 100));
    assert_eq!(s.e.credit(&s.cust).overdue, 1);
    fails_with(s.e.authorize(&s.cust, &s.merch, pid(3), 1), CUSTOMER_HAS_OVERDUE_PURCHASE);
    ok(s.e.repay(&s.cust, pid(2), 200));
    assert_eq!(s.e.credit(&s.cust).overdue, 0);
    ok(s.e.authorize(&s.cust, &s.merch, pid(3), 1));
}

#[test]
fn due_date_flagging_rules() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, pid(1), 100));
    ok(s.e.repay(&s.cust, pid(1), 100));
    s.e.set_clock(T0 + PERIOD * 5);
    // a repaid purchase can never become overdue
    fails_with(s.e.mark_overdue(&s.cust, pid(1)), PURCHASE_NOT_OUTSTANDING);
    // a purchase that does not exist
    fails_with(s.e.mark_overdue(&s.cust, pid(77)), ACCOUNT_NOT_INITIALIZED);
    assert_eq!(s.e.credit(&s.cust).overdue, 0);
    // the customer themself may flag too (anyone can)
    ok(s.e.authorize(&s.cust, &s.merch, pid(2), 10));
    s.e.set_clock(T0 + PERIOD * 20);
    let ix = s.e.mark_overdue_ix(&s.cust.key, &s.cust.key, pid(2));
    ok(s.e.send(ix, &[&s.cust.kp()]));
    assert_eq!(s.e.credit(&s.cust).overdue, 1);
}

// ═══════════════════════ model-based fuzzer ═════════════════════════════

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
    fn pick(&mut self, n: usize) -> usize {
        self.below(n as u64) as usize
    }
    /// Biased amount: boundary-ish, small, and sometimes huge.
    fn amount(&mut self, around: u64) -> u64 {
        match self.below(10) {
            0 => 0,
            1 => around,
            2 => around.saturating_add(1),
            3 => around.saturating_sub(1),
            4 => u64::MAX,
            5 | 6 => self.below(around.max(1) + 1),
            _ => 1 + self.below(2_000),
        }
    }
}

#[derive(Clone, Debug)]
struct MPurchase {
    cust: usize,
    merch: usize,
    id: u64,
    original: u64,
    outstanding: u64,
    repaid: u64,
    due_at: i64,
    status: u8,
}

#[derive(Default, Debug)]
struct FuzzStats {
    deposits: u32,
    withdraws_ok: u32,
    blocked_by_reserve: u32,
    authorized: u32,
    blocked_by_overdue: u32,
    refused_inactive_merchant: u32,
    refused_duplicate: u32,
    marked_overdue: u32,
    too_early_to_mark: u32,
    repaid_ok: u32,
    overdue_cleared: u32,
}

fn run_fuzz(seed: u64, steps: usize) -> FuzzStats {
    const NL: usize = 2;
    const NC: usize = 3;
    const NM: usize = 2;
    let mut rng = Rng(seed | 1);
    let mut st = FuzzStats::default();

    let period = [3_600i64, 86_400, PERIOD][rng.pick(3)];
    let reserve = [0u64, 300, 700, 1_500][rng.pick(4)];
    let mut e = Env::with_pool(period, reserve);

    let lps: Vec<Actor> = (0..NL).map(|_| e.actor(1_000_000)).collect();
    let stranger = e.actor(1_000); // no role: used for unauthorized attempts
    let custs: Vec<Actor> = (0..NC).map(|_| e.actor(50_000)).collect();
    let merchs: Vec<Actor> = (0..NM).map(|_| e.actor(50_000)).collect();
    let admin_dest = e.admin_ata();
    for c in &custs {
        ok(e.create_credit(c));
    }
    for m in &merchs {
        ok(e.register_merchant(m)); // all start inactive
    }
    ok(e.set_active(&merchs[0], true));

    let mut vault = 0u64;
    let mut lp_bal = vec![1_000_000u64; NL];
    let mut admin_bal = 0u64;
    let mut cust_bal = vec![50_000u64; NC];
    let mut merch_bal = vec![50_000u64; NM];
    let mut limit = vec![0u64; NC];
    let mut used = vec![0u64; NC];
    let mut active = vec![true, false];
    let mut purchases: Vec<MPurchase> = vec![];
    let mut next_id = vec![1u64; NC];
    let mut net_deposited = 0u64; // deposits - withdrawals
    let total_tokens = 1_000_000 * NL as u64 + 1_000 + 50_000 * (NC + NM) as u64;

    for step in 0..steps {
        let op = rng.below(100);
        let ctx = format!("seed={seed:#x} step={step} op={op} now={}", e.now());
        match op {
            // deposit
            0..=7 => {
                let i = rng.pick(NL);
                let around = if rng.below(10) == 0 { lp_bal[i] } else { lp_bal[i].min(1_000) };
                let amt = rng.amount(around);
                let exp_ok = amt > 0 && amt <= lp_bal[i];
                let r = e.deposit(&lps[i], amt);
                assert_eq!(r.is_ok(), exp_ok, "deposit lp{i} {amt}: {ctx} {:?}", r);
                if exp_ok {
                    st.deposits += 1;
                    vault += amt;
                    lp_bal[i] -= amt;
                    net_deposited += amt;
                }
            }
            // admin withdraw (or a stranger trying)
            8..=11 => {
                if rng.below(4) == 0 {
                    let ix = e.withdraw_ix(&stranger.key, stranger.ata, 1);
                    let r = e.send(ix, &[&stranger.kp()]);
                    assert!(r.is_err(), "non-admin withdrew: {ctx}");
                } else {
                    let withdrawable = vault.saturating_sub(reserve);
                    let around = if rng.below(3) == 0 { vault } else { withdrawable };
                    let amt = rng.amount(around);
                    let exp_ok = amt > 0 && amt <= withdrawable;
                    let r = e.withdraw(admin_dest, amt);
                    assert_eq!(r.is_ok(), exp_ok, "withdraw {amt} (vault {vault}, reserve {reserve}): {ctx} {:?}", r);
                    if exp_ok {
                        st.withdraws_ok += 1;
                        vault -= amt;
                        admin_bal += amt;
                        net_deposited -= amt;
                    } else if amt > 0 && amt <= vault {
                        st.blocked_by_reserve += 1;
                    }
                }
            }
            // set limit (admin) or an attempt by the customer themself
            12..=15 => {
                let c = rng.pick(NC);
                let lim = match rng.below(4) {
                    0 => used[c],
                    1 => used[c].saturating_sub(1),
                    2 => rng.below(10_000),
                    _ => used[c] + rng.below(5_000),
                };
                if rng.below(6) == 0 {
                    let ix = e.set_limit_ix(&custs[c].key, &custs[c].key, lim);
                    let r = e.send(ix, &[&custs[c].kp()]);
                    assert!(r.is_err(), "customer set own limit: {ctx}");
                } else {
                    let exp_ok = lim >= used[c];
                    let r = e.set_limit(&custs[c], lim);
                    assert_eq!(r.is_ok(), exp_ok, "set_limit {lim}: {ctx} {:?}", r);
                    if exp_ok {
                        limit[c] = lim;
                    }
                }
            }
            // admin (de)activates a merchant, or the merchant tries to approve themself
            16..=18 => {
                let mi = rng.pick(NM);
                let on = rng.below(3) != 0;
                if rng.below(4) == 0 {
                    let ix = e.set_active_ix(&merchs[mi].key, &merchs[mi].key, on);
                    let r = e.send(ix, &[&merchs[mi].kp()]);
                    assert!(r.is_err(), "merchant approved themself: {ctx}");
                } else {
                    ok(e.set_active(&merchs[mi], on));
                    active[mi] = on;
                }
            }
            // authorize a purchase
            19..=44 => {
                let c = rng.pick(NC);
                let mi = rng.pick(NM);
                let headroom = limit[c].saturating_sub(used[c]);
                let amt = rng.amount(headroom.min(vault));
                let id = if rng.below(12) == 0 && next_id[c] > 1 {
                    1 + rng.below(next_id[c] - 1)
                } else {
                    next_id[c]
                };
                let dup = purchases.iter().any(|p| p.cust == c && p.id == id);
                let overdue = purchases.iter().any(|p| p.cust == c && p.status == ST_OVERDUE);
                let exp_ok = amt > 0
                    && !dup
                    && !overdue
                    && active[mi]
                    && used[c].checked_add(amt).map_or(false, |n| n <= limit[c])
                    && amt <= vault;
                let r = e.authorize(&custs[c], &merchs[mi], pid(id), amt);
                assert_eq!(r.is_ok(), exp_ok, "authorize c{c} m{mi} id{id} amt{amt}: {ctx} {:?}", r);
                if exp_ok {
                    st.authorized += 1;
                    vault -= amt;
                    merch_bal[mi] += amt;
                    used[c] += amt;
                    let due_at = e.now() + period;
                    purchases.push(MPurchase { cust: c, merch: mi, id, original: amt, outstanding: amt, repaid: 0, due_at, status: ST_OUTSTANDING });
                    if id == next_id[c] {
                        next_id[c] += 1;
                    }
                } else if amt > 0 && dup {
                    st.refused_duplicate += 1;
                } else if amt > 0 && overdue {
                    st.blocked_by_overdue += 1;
                } else if amt > 0 && !active[mi] {
                    st.refused_inactive_merchant += 1;
                }
                if !exp_ok && !dup && id == next_id[c] {
                    assert!(e.purchase(&custs[c], pid(id)).is_none(), "ghost purchase: {ctx}");
                }
            }
            // repay (sometimes by the wrong wallet)
            45..=64 => {
                if purchases.is_empty() {
                    continue;
                }
                // half the time go after an overdue purchase, and often pay it off exactly
                let overdue_idx: Vec<usize> = purchases
                    .iter()
                    .enumerate()
                    .filter(|(_, p)| p.status == ST_OVERDUE)
                    .map(|(i, _)| i)
                    .collect();
                let i = if !overdue_idx.is_empty() && rng.below(2) == 0 {
                    overdue_idx[rng.pick(overdue_idx.len())]
                } else {
                    rng.pick(purchases.len())
                };
                let p = purchases[i].clone();
                let amt = if rng.below(3) == 0 { p.outstanding } else { rng.amount(p.outstanding) };
                let payer = if rng.below(10) == 0 { (p.cust + 1) % NC } else { p.cust };
                let exp_ok = payer == p.cust && amt > 0 && amt <= p.outstanding && amt <= cust_bal[payer];
                let ix = e.repay_ix(&custs[payer], &custs[p.cust].key, pid(p.id), amt);
                let r = e.send(ix, &[&custs[payer].kp()]);
                assert_eq!(r.is_ok(), exp_ok, "repay payer{payer} p{:?} amt{amt}: {ctx} {:?}", p, r);
                if exp_ok {
                    st.repaid_ok += 1;
                    cust_bal[payer] -= amt;
                    vault += amt;
                    used[p.cust] -= amt;
                    let q = &mut purchases[i];
                    q.outstanding -= amt;
                    q.repaid += amt;
                    if q.outstanding == 0 {
                        if q.status == ST_OVERDUE {
                            st.overdue_cleared += 1;
                        }
                        q.status = ST_REPAID;
                    }
                }
            }
            // keeper flags an overdue purchase
            65..=79 => {
                if purchases.is_empty() {
                    continue;
                }
                let i = rng.pick(purchases.len());
                let p = purchases[i].clone();
                let exp_ok = p.status == ST_OUTSTANDING && p.outstanding > 0 && e.now() > p.due_at;
                let r = e.mark_overdue(&custs[p.cust], pid(p.id));
                assert_eq!(r.is_ok(), exp_ok, "mark_overdue p{:?}: {ctx} {:?}", p, r);
                if exp_ok {
                    st.marked_overdue += 1;
                    purchases[i].status = ST_OVERDUE;
                } else if p.status == ST_OUTSTANDING && p.outstanding > 0 {
                    st.too_early_to_mark += 1;
                }
            }
            // time passes
            _ => {
                let jump = match rng.below(10) {
                    0..=6 => rng.below(period as u64 / 20 + 1),
                    7..=8 => rng.below(period as u64 / 2 + 1),
                    _ => period as u64 / 2 + rng.below(period as u64 * 2),
                };
                e.set_clock(e.now() + 1 + jump as i64);
            }
        }

        // ── full-state reconciliation after EVERY step ─────────────────
        assert_eq!(e.vault_balance(), vault, "vault: {ctx}");
        for (i, l) in lps.iter().enumerate() {
            assert_eq!(e.token_balance(&l.ata), lp_bal[i], "lp{i} balance: {ctx}");
        }
        assert_eq!(e.token_balance(&admin_dest), admin_bal, "admin balance: {ctx}");
        for (i, c) in custs.iter().enumerate() {
            assert_eq!(e.token_balance(&c.ata), cust_bal[i], "cust{i} balance: {ctx}");
            let cs = e.credit(c);
            assert_eq!(cs.used, used[i], "cust{i} used: {ctx}");
            assert_eq!(cs.limit, limit[i], "cust{i} limit: {ctx}");
            assert!(cs.used <= cs.limit, "REQ-32 used > limit for cust{i}: {ctx}");
            let debt: u64 = purchases.iter().filter(|p| p.cust == i).map(|p| p.outstanding).sum();
            assert_eq!(cs.used, debt, "used != sum(outstanding) for cust{i}: {ctx}");
            let n_overdue = purchases.iter().filter(|p| p.cust == i && p.status == ST_OVERDUE).count() as u32;
            assert_eq!(cs.overdue, n_overdue, "overdue count for cust{i}: {ctx}");
        }
        for (i, m) in merchs.iter().enumerate() {
            assert_eq!(e.token_balance(&m.ata), merch_bal[i], "merch{i} balance: {ctx}");
            assert_eq!(e.merchant(m), Some((m.key, active[i])), "merch{i} active flag: {ctx}");
        }
        let sum = e.vault_balance()
            + lps.iter().map(|l| e.token_balance(&l.ata)).sum::<u64>()
            + e.token_balance(&admin_dest)
            + e.token_balance(&stranger.ata)
            + custs.iter().map(|c| e.token_balance(&c.ata)).sum::<u64>()
            + merchs.iter().map(|m| e.token_balance(&m.ata)).sum::<u64>();
        assert_eq!(sum, total_tokens, "token conservation: {ctx}");
        // idle cash + everything lent out == what providers put in, less admin withdrawals
        assert_eq!(e.vault_balance() + used.iter().sum::<u64>(), net_deposited, "solvency identity: {ctx}");
        for p in &purchases {
            let on = e.purchase(&custs[p.cust], pid(p.id)).expect("purchase vanished");
            assert_eq!(
                (on.original, on.outstanding, on.repaid, on.status, on.due_at),
                (p.original, p.outstanding, p.repaid, p.status, p.due_at),
                "purchase {:?}: {ctx}", p
            );
            assert_eq!(on.original, on.outstanding + on.repaid, "REQ-33/34 books balance: {ctx}");
            assert_eq!((on.customer, on.merchant, on.id), (custs[p.cust].key, merchs[p.merch].key, pid(p.id)), "identity: {ctx}");
        }
    }
    st
}

#[test]
fn fuzz_seed_1() { let _ = run_fuzz(0x9E3779B97F4A7C15, 600); }
#[test]
fn fuzz_seed_2() { let _ = run_fuzz(0xD1B54A32D192ED03, 600); }
#[test]
fn fuzz_seed_3() { let _ = run_fuzz(0xA24BAED4963EE407, 600); }
#[test]
fn fuzz_seed_4() { let _ = run_fuzz(0x1234567, 600); }
#[test]
fn fuzz_seed_5() { let _ = run_fuzz(0xDEADBEEFCAFE, 600); }
#[test]
fn fuzz_seed_6() { let _ = run_fuzz(0x0BAD5EED, 600); }
#[test]
fn fuzz_seed_7() { let _ = run_fuzz(0xFEEDFACE, 600); }
#[test]
fn fuzz_seed_8() { let _ = run_fuzz(0x5555AAAA, 600); }

/// The fuzzer is only convincing if it reaches the interesting branches. Coverage is
/// asserted in aggregate over several seeds (one seed may legitimately miss a rare branch).
#[test]
fn fuzz_reaches_every_interesting_branch() {
    let mut t = FuzzStats::default();
    for seed in [0x9E3779B97F4A7C15u64, 0xD1B54A32D192ED03, 0xA24BAED4963EE407, 0x1234567, 0xDEADBEEFCAFE, 0x0BAD5EED] {
        let s = run_fuzz(seed, 600);
        t.deposits += s.deposits;
        t.withdraws_ok += s.withdraws_ok;
        t.blocked_by_reserve += s.blocked_by_reserve;
        t.authorized += s.authorized;
        t.blocked_by_overdue += s.blocked_by_overdue;
        t.refused_inactive_merchant += s.refused_inactive_merchant;
        t.refused_duplicate += s.refused_duplicate;
        t.marked_overdue += s.marked_overdue;
        t.too_early_to_mark += s.too_early_to_mark;
        t.repaid_ok += s.repaid_ok;
        t.overdue_cleared += s.overdue_cleared;
    }
    println!("aggregate coverage: {t:?}");
    assert!(t.deposits > 20 && t.withdraws_ok > 10 && t.authorized > 80 && t.repaid_ok > 60, "{t:?}");
    assert!(t.blocked_by_reserve > 8, "reserve under-exercised: {t:?}");
    assert!(t.marked_overdue > 5 && t.too_early_to_mark > 3, "overdue flagging under-exercised: {t:?}");
    assert!(t.blocked_by_overdue > 3, "overdue block under-exercised: {t:?}");
    assert!(t.overdue_cleared > 2, "overdue clearing under-exercised: {t:?}");
    assert!(t.refused_inactive_merchant > 3 && t.refused_duplicate > 1, "{t:?}");
}

/// Longer soak run: `cargo test --test brute fuzz_soak -- --ignored`.
/// Tune with SOAK_SEEDS (default 10) and SOAK_STEPS (default 1000).
#[test]
#[ignore]
fn fuzz_soak() {
    let seeds: u64 = std::env::var("SOAK_SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(10);
    let steps: usize = std::env::var("SOAK_STEPS").ok().and_then(|v| v.parse().ok()).unwrap_or(1_000);
    for s in 0..seeds {
        let _ = run_fuzz(0x9E3779B97F4A7C15u64.wrapping_mul(s + 11), steps);
    }
}
