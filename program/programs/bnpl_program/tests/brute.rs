//! Brute-force test suite for `bnpl_program`, run against the real compiled
//! SBF binary inside LiteSVM (no validator needed).
//!
//!   anchor build            # produces target/deploy/bnpl_program.so
//!   cargo test -p bnpl_program --test brute
//!
//! Override the binary location with BNPL_SO=/path/to/bnpl_program.so.
//!
//! Layout of this file
//!   1. harness (accounts, token helpers, tx sending, raw state decoders)
//!   2. deterministic unit/negative tests, one per instruction and constraint
//!   3. a model-based fuzzer that replays thousands of random operations,
//!      predicts success/failure and every balance from a pure-Rust model, and
//!      compares against the chain after every single transaction.

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        clock::Clock,
        instruction::Instruction,
        program_option::COption,
        program_pack::Pack,
    },
    system_program, InstructionData, ToAccountMetas,
};
use anchor_spl::token::spl_token::{
    self,
    state::{Account as TokAcc, AccountState, Mint},
};
use bnpl_program::{accounts, instruction};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

// ───────────────────────────── error codes ──────────────────────────────
// BnplError starts at 6000, in declaration order.
const UNAUTHORIZED: u32 = 6000;
const INVALID_AMOUNT: u32 = 6001;
const CREDIT_LIMIT_EXCEEDED: u32 = 6002;
const LIMIT_BELOW_DEBT: u32 = 6003;
const MATH_OVERFLOW: u32 = 6004;
const PURCHASE_NOT_ACTIVE: u32 = 6005;
const REPAYMENT_EXCEEDS_DEBT: u32 = 6006;
const REFUND_EXCEEDS_DEBT: u32 = 6007;
const INVALID_SETTLEMENT_ACCOUNT: u32 = 6008;
const PURCHASE_CREDIT_MISMATCH: u32 = 6009;
const INVALID_DUE_DATE: u32 = 6010;

// Anchor framework error codes.
const CONSTRAINT_HAS_ONE: u32 = 2001;
const CONSTRAINT_ADDRESS: u32 = 2012;
const CONSTRAINT_SEEDS: u32 = 2006;
const ACCOUNT_NOT_INITIALIZED: u32 = 3012;

const ST_ACTIVE: u8 = 1;
const ST_SETTLED: u8 = 2;
const ST_REFUNDED: u8 = 3;

// SPL token program custom error: insufficient funds.
const SPL_INSUFFICIENT_FUNDS: u32 = 1;

// ───────────────────────────── harness ──────────────────────────────────

/// Locate the compiled program. Order: $BNPL_SO, then walk up from the crate
/// directory looking for `target/deploy/bnpl_program.so`, so it works whether
/// the crate sits at the workspace root or under `programs/<name>/`.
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

fn rent_id() -> Pubkey {
    "SysvarRent111111111111111111111111111111111".parse().unwrap()
}

fn pid() -> Pubkey {
    bnpl_program::ID
}

fn pool_pda(admin: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"pool", admin.as_ref()], &pid()).0
}
fn vault_auth_pda(pool: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"vault-authority", pool.as_ref()], &pid()).0
}
fn vault_pda(pool: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"vault", pool.as_ref()], &pid()).0
}
fn credit_pda(pool: &Pubkey, customer: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"credit", pool.as_ref(), customer.as_ref()], &pid()).0
}
fn merchant_pda(pool: &Pubkey, auth: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"merchant", pool.as_ref(), auth.as_ref()], &pid()).0
}
fn purchase_pda(credit: &Pubkey, id: u64) -> Pubkey {
    Pubkey::find_program_address(&[b"purchase", credit.as_ref(), &id.to_le_bytes()], &pid()).0
}

/// A failed transaction, reduced to what the tests care about.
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
    /// Token account (customer source / merchant settlement / depositor source).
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
    vault_auth: Pubkey,
    vault: Pubkey,
}

impl Env {
    fn new() -> Env {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(pid(), so_path())
            .expect("failed to load the BNPL .so (see so_path)");
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let mint = Pubkey::new_unique();
        put_mint(&mut svm, mint, admin.pubkey());
        let pool = pool_pda(&admin.pubkey());
        let mut e = Env {
            svm,
            vault_auth: vault_auth_pda(&pool),
            vault: vault_pda(&pool),
            pool,
            mint,
            admin,
        };
        e.init_pool().expect("initialize_pool");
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

    // ── instruction builders ────────────────────────────────────────────
    fn init_pool(&mut self) -> Tx {
        let ix = Instruction {
            program_id: pid(),
            accounts: accounts::InitializePool {
                admin: self.admin.pubkey(),
                settlement_mint: self.mint,
                pool: self.pool,
                vault_authority: self.vault_auth,
                vault: self.vault,
                token_program: spl_token::ID,
                system_program: system_program::ID,
                rent: rent_id(),
            }
            .to_account_metas(None),
            data: instruction::InitializePool {}.data(),
        };
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    fn create_credit(&mut self, c: &Actor) -> Tx {
        let ix = Instruction {
            program_id: pid(),
            accounts: accounts::CreateCustomerCreditAccount {
                customer: c.key,
                pool: self.pool,
                credit_account: credit_pda(&self.pool, &c.key),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: instruction::CreateCustomerCreditAccount {}.data(),
        };
        self.send(ix, &[&c.kp()])
    }

    fn set_limit_ix(&self, admin: &Pubkey, pool: Pubkey, credit: Pubkey, limit: u64) -> Instruction {
        Instruction {
            program_id: pid(),
            accounts: accounts::SetCreditLimit { admin: *admin, pool, credit_account: credit }
                .to_account_metas(None),
            data: instruction::SetCreditLimit { limit }.data(),
        }
    }
    fn set_limit(&mut self, c: &Actor, limit: u64) -> Tx {
        let ix = self.set_limit_ix(&self.admin.pubkey(), self.pool, credit_pda(&self.pool, &c.key), limit);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    fn register_merchant(&mut self, m: &Actor) -> Tx {
        self.register_merchant_with(m, m.ata)
    }
    fn register_merchant_with(&mut self, m: &Actor, settlement: Pubkey) -> Tx {
        let ix = Instruction {
            program_id: pid(),
            accounts: accounts::RegisterMerchant {
                merchant_authority: m.key,
                pool: self.pool,
                settlement_account: settlement,
                merchant: merchant_pda(&self.pool, &m.key),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: instruction::RegisterMerchant {}.data(),
        };
        self.send(ix, &[&m.kp()])
    }

    fn authorize_ix(&self, c: &Actor, m: &Actor, id: u64, amount: u64, term: i64) -> Instruction {
        let credit = credit_pda(&self.pool, &c.key);
        Instruction {
            program_id: pid(),
            accounts: accounts::AuthorizePurchase {
                customer: c.key,
                pool: self.pool,
                credit_account: credit,
                vault_authority: self.vault_auth,
                vault: self.vault,
                merchant: merchant_pda(&self.pool, &m.key),
                merchant_destination: m.ata,
                purchase: purchase_pda(&credit, id),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: instruction::AuthorizePurchase { id, amount, term }.data(),
        }
    }
    fn authorize(&mut self, c: &Actor, m: &Actor, id: u64, amount: u64, term: i64) -> Tx {
        let ix = self.authorize_ix(c, m, id, amount, term);
        self.send(ix, &[&c.kp()])
    }

    fn repay_ix(&self, c: &Actor, purchase_owner: &Actor, id: u64, amount: u64) -> Instruction {
        let credit = credit_pda(&self.pool, &c.key);
        let pcredit = credit_pda(&self.pool, &purchase_owner.key);
        Instruction {
            program_id: pid(),
            accounts: accounts::Repay {
                customer: c.key,
                pool: self.pool,
                credit_account: credit,
                purchase: purchase_pda(&pcredit, id),
                customer_source: c.ata,
                vault: self.vault,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::Repay { amount }.data(),
        }
    }
    fn repay(&mut self, c: &Actor, id: u64, amount: u64) -> Tx {
        let ix = self.repay_ix(c, c, id, amount);
        self.send(ix, &[&c.kp()])
    }

    fn refund_ix(&self, m: &Actor, c: &Actor, id: u64, amount: Option<u64>) -> Instruction {
        let credit = credit_pda(&self.pool, &c.key);
        let metas = accounts::RefundPurchase {
            merchant_authority: m.key,
            pool: self.pool,
            credit_account: credit,
            purchase: purchase_pda(&credit, id),
            merchant: merchant_pda(&self.pool, &m.key),
            merchant_source: m.ata,
            vault: self.vault,
            token_program: spl_token::ID,
        }
        .to_account_metas(None);
        let data = match amount {
            Some(amount) => instruction::RefundPurchase { amount }.data(),
            None => instruction::CancelPurchase {}.data(),
        };
        Instruction { program_id: pid(), accounts: metas, data }
    }
    fn refund(&mut self, m: &Actor, c: &Actor, id: u64, amount: u64) -> Tx {
        let ix = self.refund_ix(m, c, id, Some(amount));
        self.send(ix, &[&m.kp()])
    }
    fn cancel(&mut self, m: &Actor, c: &Actor, id: u64) -> Tx {
        let ix = self.refund_ix(m, c, id, None);
        self.send(ix, &[&m.kp()])
    }

    fn deposit_ix(&self, d: &Actor, amount: u64) -> Instruction {
        Instruction {
            program_id: pid(),
            accounts: accounts::DepositLiquidity {
                depositor: d.key,
                pool: self.pool,
                depositor_source: d.ata,
                vault: self.vault,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::DepositLiquidity { amount }.data(),
        }
    }
    fn deposit(&mut self, d: &Actor, amount: u64) -> Tx {
        let ix = self.deposit_ix(d, amount);
        self.send(ix, &[&d.kp()])
    }

    fn withdraw_ix(&self, admin: &Pubkey, dest: Pubkey, amount: u64) -> Instruction {
        Instruction {
            program_id: pid(),
            accounts: accounts::WithdrawLiquidity {
                admin: *admin,
                pool: self.pool,
                vault_authority: self.vault_auth,
                vault: self.vault,
                destination: dest,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: instruction::WithdrawLiquidity { amount }.data(),
        }
    }
    fn withdraw(&mut self, dest: Pubkey, amount: u64) -> Tx {
        let ix = self.withdraw_ix(&self.admin.pubkey(), dest, amount);
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin])
    }

    fn set_clock(&mut self, ts: i64) {
        let mut c: Clock = self.svm.get_sysvar();
        c.unix_timestamp = ts;
        self.svm.set_sysvar(&c);
    }
    fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    // ── raw state decoders (state structs are private to the crate) ─────
    fn credit(&self, c: &Actor) -> CreditState {
        let a = self
            .svm
            .get_account(&credit_pda(&self.pool, &c.key))
            .expect("credit account missing");
        let d = &a.data;
        CreditState {
            pool: Pubkey::try_from(&d[8..40]).unwrap(),
            owner: Pubkey::try_from(&d[40..72]).unwrap(),
            limit: u64::from_le_bytes(d[72..80].try_into().unwrap()),
            used: u64::from_le_bytes(d[80..88].try_into().unwrap()),
        }
    }
    fn purchase(&self, c: &Actor, id: u64) -> Option<PurchaseState> {
        let credit = credit_pda(&self.pool, &c.key);
        let a = self.svm.get_account(&purchase_pda(&credit, id))?;
        if a.data.len() < 138 {
            return None;
        }
        let d = &a.data;
        Some(PurchaseState {
            merchant: Pubkey::try_from(&d[72..104]).unwrap(),
            id: u64::from_le_bytes(d[104..112].try_into().unwrap()),
            amount: u64::from_le_bytes(d[112..120].try_into().unwrap()),
            repaid: u64::from_le_bytes(d[120..128].try_into().unwrap()),
            due: i64::from_le_bytes(d[128..136].try_into().unwrap()),
            status: d[136],
        })
    }
}

#[derive(Debug, PartialEq, Eq, Clone)]
struct CreditState {
    pool: Pubkey,
    owner: Pubkey,
    limit: u64,
    used: u64,
}
#[derive(Debug, PartialEq, Eq, Clone)]
struct PurchaseState {
    merchant: Pubkey,
    id: u64,
    amount: u64,
    repaid: u64,
    due: i64,
    status: u8,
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

fn put_token(svm: &mut LiteSVM, key: Pubkey, mint: Pubkey, owner: Pubkey, amount: u64) {
    let mut data = vec![0u8; TokAcc::LEN];
    TokAcc::pack(
        TokAcc {
            mint,
            owner,
            amount,
            delegate: COption::None,
            state: AccountState::Initialized,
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

/// Env with one funded vault, one customer with a limit, one merchant.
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
    ok(e.register_merchant(&merch));
    Scene { e, cust, merch }
}

// ═════════════════════════ 1. initialize_pool ═══════════════════════════

#[test]
fn init_pool_sets_state_and_vault() {
    let e = Env::new();
    let a = e.svm.get_account(&e.pool).unwrap();
    assert_eq!(a.owner, pid());
    assert_eq!(a.data.len(), 107);
    assert_eq!(Pubkey::try_from(&a.data[8..40]).unwrap(), e.admin.pubkey());
    assert_eq!(Pubkey::try_from(&a.data[40..72]).unwrap(), e.mint);
    assert_eq!(Pubkey::try_from(&a.data[72..104]).unwrap(), e.vault);
    let v = TokAcc::unpack(&e.svm.get_account(&e.vault).unwrap().data).unwrap();
    assert_eq!(v.mint, e.mint);
    assert_eq!(v.owner, e.vault_auth, "vault must be owned by the vault-authority PDA");
    assert_eq!(v.amount, 0);
}

#[test]
fn init_pool_twice_fails() {
    let mut e = Env::new();
    fails(e.init_pool());
}

#[test]
fn init_pool_wrong_pda_or_vault_fails() {
    let mut e = Env::new();
    let other = Keypair::new();
    e.fund_sol(&other.pubkey());
    // other admin, but passing the original admin's pool PDA -> seeds mismatch
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::InitializePool {
            admin: other.pubkey(),
            settlement_mint: e.mint,
            pool: e.pool,
            vault_authority: e.vault_auth,
            vault: e.vault,
            token_program: spl_token::ID,
            system_program: system_program::ID,
            rent: rent_id(),
        }
        .to_account_metas(None),
        data: instruction::InitializePool {}.data(),
    };
    fails(e.send(ix, &[&other]));
}

#[test]
fn two_admins_have_independent_pools() {
    let mut e = Env::new();
    let admin2 = Keypair::new();
    e.fund_sol(&admin2.pubkey());
    let pool2 = pool_pda(&admin2.pubkey());
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::InitializePool {
            admin: admin2.pubkey(),
            settlement_mint: e.mint,
            pool: pool2,
            vault_authority: vault_auth_pda(&pool2),
            vault: vault_pda(&pool2),
            token_program: spl_token::ID,
            system_program: system_program::ID,
            rent: rent_id(),
        }
        .to_account_metas(None),
        data: instruction::InitializePool {}.data(),
    };
    ok(e.send(ix, &[&admin2]));
    assert_ne!(pool2, e.pool);
}

// ═══════════════════ 2. create_customer_credit_account ══════════════════

#[test]
fn credit_account_starts_empty() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    let s = e.credit(&c);
    assert_eq!((s.limit, s.used), (0, 0));
    assert_eq!(s.owner, c.key);
    assert_eq!(s.pool, e.pool);
}

#[test]
fn credit_account_duplicate_fails() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    fails(e.create_credit(&c));
}

#[test]
fn credit_account_for_someone_else_needs_their_signature() {
    let mut e = Env::new();
    let victim = e.actor(0);
    let attacker = e.actor(0);
    // attacker tries to create the victim's credit PDA while signing as themselves
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::CreateCustomerCreditAccount {
            customer: attacker.key,
            pool: e.pool,
            credit_account: credit_pda(&e.pool, &victim.key),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
        data: instruction::CreateCustomerCreditAccount {}.data(),
    };
    fails_with(e.send(ix, &[&attacker.kp()]), CONSTRAINT_SEEDS);
}

// ═════════════════════════ 3. set_credit_limit ══════════════════════════

#[test]
fn only_admin_can_set_limit() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    // customer tries to raise their own limit
    let ix = e.set_limit_ix(&c.key, e.pool, credit_pda(&e.pool, &c.key), 1_000);
    fails_with(e.send(ix, &[&c.kp()]), CONSTRAINT_HAS_ONE);
    assert_eq!(e.credit(&c).limit, 0);
}

#[test]
fn admin_of_another_pool_cannot_set_limit_here() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    // second pool with a different admin
    let admin2 = Keypair::new();
    e.fund_sol(&admin2.pubkey());
    let pool2 = pool_pda(&admin2.pubkey());
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::InitializePool {
            admin: admin2.pubkey(),
            settlement_mint: e.mint,
            pool: pool2,
            vault_authority: vault_auth_pda(&pool2),
            vault: vault_pda(&pool2),
            token_program: spl_token::ID,
            system_program: system_program::ID,
            rent: rent_id(),
        }
        .to_account_metas(None),
        data: instruction::InitializePool {}.data(),
    };
    ok(e.send(ix, &[&admin2]));
    // admin2 + pool2, but credit account belongs to pool 1 -> has_one = pool fails
    let ix = e.set_limit_ix(&admin2.pubkey(), pool2, credit_pda(&e.pool, &c.key), 5);
    fails_with(e.send(ix, &[&admin2]), CONSTRAINT_HAS_ONE);
    // admin2 + admin2's pool is fine for admin2's own pool only; original pool
    // passed with admin2 signing -> has_one = admin fails
    let ix = e.set_limit_ix(&admin2.pubkey(), e.pool, credit_pda(&e.pool, &c.key), 5);
    fails_with(e.send(ix, &[&admin2]), CONSTRAINT_HAS_ONE);
    assert_eq!(e.credit(&c).limit, 0);
}

#[test]
fn limit_can_be_raised_lowered_and_zeroed_when_unused() {
    let mut e = Env::new();
    let c = e.actor(0);
    ok(e.create_credit(&c));
    for l in [100, 5, 0, u64::MAX, 1] {
        ok(e.set_limit(&c, l));
        assert_eq!(e.credit(&c).limit, l);
    }
}

#[test]
fn limit_cannot_drop_below_debt_but_can_equal_it() {
    let mut s = scene(10_000, 1_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 600, 3600));
    fails_with(s.e.set_limit(&s.cust, 599), LIMIT_BELOW_DEBT);
    assert_eq!(s.e.credit(&s.cust).limit, 1_000, "failed set must not persist");
    ok(s.e.set_limit(&s.cust, 600));
    assert_eq!(s.e.credit(&s.cust).limit, 600);
}

#[test]
fn set_limit_on_uninitialised_credit_account_fails() {
    let mut e = Env::new();
    let c = e.actor(0);
    let ix = e.set_limit_ix(&e.admin.pubkey(), e.pool, credit_pda(&e.pool, &c.key), 10);
    let admin = e.admin.insecure_clone();
    fails_with(e.send(ix, &[&admin]), ACCOUNT_NOT_INITIALIZED);
}

// ═════════════════════════ 4. register_merchant ═════════════════════════

#[test]
fn merchant_registration_records_settlement_account() {
    let mut e = Env::new();
    let m = e.actor(0);
    ok(e.register_merchant(&m));
    let a = e.svm.get_account(&merchant_pda(&e.pool, &m.key)).unwrap();
    assert_eq!(Pubkey::try_from(&a.data[8..40]).unwrap(), e.pool);
    assert_eq!(Pubkey::try_from(&a.data[40..72]).unwrap(), m.key);
    assert_eq!(Pubkey::try_from(&a.data[72..104]).unwrap(), m.ata);
}

#[test]
fn merchant_registration_rejects_foreign_settlement_account() {
    let mut e = Env::new();
    let m = e.actor(0);
    let other = e.actor(0);
    fails_with(e.register_merchant_with(&m, other.ata), INVALID_SETTLEMENT_ACCOUNT);
}

#[test]
fn merchant_registration_rejects_wrong_mint() {
    let mut e = Env::new();
    let m = e.actor(0);
    let bad_mint = Pubkey::new_unique();
    put_mint(&mut e.svm, bad_mint, e.admin.pubkey());
    let bad_ata = Pubkey::new_unique();
    put_token(&mut e.svm, bad_ata, bad_mint, m.key, 0);
    fails_with(e.register_merchant_with(&m, bad_ata), INVALID_SETTLEMENT_ACCOUNT);
}

#[test]
fn merchant_registration_twice_fails() {
    let mut e = Env::new();
    let m = e.actor(0);
    ok(e.register_merchant(&m));
    fails(e.register_merchant(&m));
}

// ═════════════════ 5. deposit_liquidity / withdraw_liquidity ════════════

#[test]
fn deposit_moves_tokens_into_vault() {
    let mut e = Env::new();
    let d = e.actor(1_000);
    ok(e.deposit(&d, 400));
    assert_eq!(e.vault_balance(), 400);
    assert_eq!(e.token_balance(&d.ata), 600);
    ok(e.deposit(&d, 600));
    assert_eq!(e.vault_balance(), 1_000);
    assert_eq!(e.token_balance(&d.ata), 0);
}

#[test]
fn deposit_zero_or_too_much_fails() {
    let mut e = Env::new();
    let d = e.actor(100);
    fails_with(e.deposit(&d, 0), INVALID_AMOUNT);
    fails_with(e.deposit(&d, 101), SPL_INSUFFICIENT_FUNDS);
    assert_eq!(e.vault_balance(), 0);
}

#[test]
fn deposit_from_someone_elses_token_account_fails() {
    let mut e = Env::new();
    let thief = e.actor(0);
    let victim = e.actor(500);
    let mut ix = e.deposit_ix(&thief, 100);
    // swap the source for the victim's account
    ix.accounts[1 + 1].pubkey = victim.ata; // depositor_source is 3rd meta (index 2)
    fails_with(e.send(ix, &[&thief.kp()]), INVALID_SETTLEMENT_ACCOUNT);
    assert_eq!(e.token_balance(&victim.ata), 500);
}

#[test]
fn deposit_with_wrong_mint_fails() {
    let mut e = Env::new();
    let d = e.actor(0);
    let bad_mint = Pubkey::new_unique();
    put_mint(&mut e.svm, bad_mint, e.admin.pubkey());
    let bad_ata = Pubkey::new_unique();
    put_token(&mut e.svm, bad_ata, bad_mint, d.key, 100);
    let mut d2 = d.clone();
    d2.ata = bad_ata;
    fails_with(e.deposit(&d2, 10), INVALID_SETTLEMENT_ACCOUNT);
}

#[test]
fn deposit_to_a_fake_vault_fails() {
    let mut e = Env::new();
    let d = e.actor(100);
    let fake = Pubkey::new_unique();
    put_token(&mut e.svm, fake, e.mint, d.key, 0);
    let mut ix = e.deposit_ix(&d, 10);
    ix.accounts[3].pubkey = fake; // vault
    fails_with(e.send(ix, &[&d.kp()]), CONSTRAINT_ADDRESS);
}

#[test]
fn only_admin_withdraws() {
    let mut e = Env::new();
    let d = e.actor(1_000);
    ok(e.deposit(&d, 1_000));
    let thief = e.actor(0);
    let ix = e.withdraw_ix(&thief.key, thief.ata, 1);
    fails_with(e.send(ix, &[&thief.kp()]), CONSTRAINT_HAS_ONE);
    assert_eq!(e.vault_balance(), 1_000);
}

#[test]
fn admin_withdraw_bounds() {
    let mut e = Env::new();
    let d = e.actor(1_000);
    ok(e.deposit(&d, 1_000));
    let dest = e.actor(0);
    fails_with(e.withdraw(dest.ata, 0), INVALID_AMOUNT);
    fails_with(e.withdraw(dest.ata, 1_001), SPL_INSUFFICIENT_FUNDS);
    ok(e.withdraw(dest.ata, 1_000));
    assert_eq!(e.vault_balance(), 0);
    assert_eq!(e.token_balance(&dest.ata), 1_000);
    fails_with(e.withdraw(dest.ata, 1), SPL_INSUFFICIENT_FUNDS);
}

#[test]
fn withdraw_to_wrong_mint_fails() {
    let mut e = Env::new();
    let d = e.actor(100);
    ok(e.deposit(&d, 100));
    let bad_mint = Pubkey::new_unique();
    put_mint(&mut e.svm, bad_mint, e.admin.pubkey());
    let bad = Pubkey::new_unique();
    put_token(&mut e.svm, bad, bad_mint, d.key, 0);
    fails_with(e.withdraw(bad, 1), INVALID_SETTLEMENT_ACCOUNT);
}

// ═══════════════════════ 6. authorize_purchase ══════════════════════════

#[test]
fn authorize_happy_path_moves_funds_and_records_everything() {
    let mut s = scene(10_000, 5_000);
    s.e.set_clock(1_700_000_000);
    let m_before = s.e.token_balance(&s.merch.ata);
    ok(s.e.authorize(&s.cust, &s.merch, 42, 1_234, 86_400));
    assert_eq!(s.e.vault_balance(), 10_000 - 1_234);
    assert_eq!(s.e.token_balance(&s.merch.ata), m_before + 1_234);
    assert_eq!(s.e.credit(&s.cust).used, 1_234);
    let p = s.e.purchase(&s.cust, 42).unwrap();
    assert_eq!(p.amount, 1_234);
    assert_eq!(p.repaid, 0);
    assert_eq!(p.id, 42);
    assert_eq!(p.status, ST_ACTIVE);
    assert_eq!(p.due, 1_700_000_000 + 86_400);
    assert_eq!(p.merchant, merchant_pda(&s.e.pool, &s.merch.key));
}

#[test]
fn authorize_invalid_inputs() {
    let mut s = scene(10_000, 5_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 0, 100), INVALID_AMOUNT);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 10, 0), INVALID_DUE_DATE);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 10, -1), INVALID_DUE_DATE);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 10, i64::MIN), INVALID_DUE_DATE);
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert!(s.e.purchase(&s.cust, 1).is_none());
}

#[test]
fn authorize_limit_boundaries() {
    let mut s = scene(10_000, 1_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 1_001, 100), CREDIT_LIMIT_EXCEEDED);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100)); // exactly at limit
    fails_with(s.e.authorize(&s.cust, &s.merch, 2, 1, 100), CREDIT_LIMIT_EXCEEDED);
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
}

#[test]
fn authorize_u64_overflow_is_caught() {
    let mut s = scene(10_000, u64::MAX);
    // vault only has 10_000 but we want to prove the *math* guard fires
    // before the transfer: used (1) + u64::MAX overflows.
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1, 100));
    fails_with(s.e.authorize(&s.cust, &s.merch, 2, u64::MAX, 100), MATH_OVERFLOW);
}

#[test]
fn authorize_term_overflow_is_caught() {
    let mut s = scene(10_000, 5_000);
    s.e.set_clock(1_700_000_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 10, i64::MAX), MATH_OVERFLOW);
    ok(s.e.authorize(&s.cust, &s.merch, 2, 10, i64::MAX - 1_700_000_000));
}

#[test]
fn authorize_requires_vault_liquidity() {
    let mut s = scene(500, 5_000);
    fails_with(s.e.authorize(&s.cust, &s.merch, 1, 501, 100), SPL_INSUFFICIENT_FUNDS);
    assert_eq!(s.e.credit(&s.cust).used, 0, "failed transfer must roll back used_amount");
    ok(s.e.authorize(&s.cust, &s.merch, 1, 500, 100));
    assert_eq!(s.e.vault_balance(), 0);
}

#[test]
fn authorize_duplicate_purchase_id_fails() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 7, 100, 100));
    fails(s.e.authorize(&s.cust, &s.merch, 7, 100, 100));
    assert_eq!(s.e.credit(&s.cust).used, 100);
}

#[test]
fn authorize_cannot_use_someone_elses_credit() {
    let mut s = scene(10_000, 5_000);
    let attacker = s.e.actor(0);
    ok(s.e.create_credit(&attacker));
    // attacker signs but points at the victim's credit account
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, 1, 100, 100);
    ix.accounts[0].pubkey = attacker.key; // customer signer
    ix.accounts[0].is_signer = true;
    fails(s.e.send(ix, &[&attacker.kp()]));
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 10_000);
}

#[test]
fn authorize_rejects_merchant_destination_swap() {
    let mut s = scene(10_000, 5_000);
    let thief = s.e.actor(0);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, 1, 100, 100);
    ix.accounts[6].pubkey = thief.ata; // merchant_destination
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_SETTLEMENT_ACCOUNT);
    assert_eq!(s.e.token_balance(&thief.ata), 0);
}

#[test]
fn authorize_rejects_fake_vault_and_fake_authority() {
    let mut s = scene(10_000, 5_000);
    let fake = Pubkey::new_unique();
    put_token(&mut s.e.svm, fake, s.e.mint, s.cust.key, 1_000_000);
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, 1, 100, 100);
    ix.accounts[4].pubkey = fake; // vault
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_ADDRESS);

    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, 1, 100, 100);
    ix.accounts[3].pubkey = s.cust.key; // vault_authority
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_SEEDS);
}

#[test]
fn authorize_merchant_from_another_pool_is_rejected() {
    let mut s = scene(10_000, 5_000);
    let admin2 = Keypair::new();
    s.e.fund_sol(&admin2.pubkey());
    let pool2 = pool_pda(&admin2.pubkey());
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::InitializePool {
            admin: admin2.pubkey(),
            settlement_mint: s.e.mint,
            pool: pool2,
            vault_authority: vault_auth_pda(&pool2),
            vault: vault_pda(&pool2),
            token_program: spl_token::ID,
            system_program: system_program::ID,
            rent: rent_id(),
        }
        .to_account_metas(None),
        data: instruction::InitializePool {}.data(),
    };
    ok(s.e.send(ix, &[&admin2]));
    // register a merchant in pool2
    let m2 = s.e.actor(0);
    let ix = Instruction {
        program_id: pid(),
        accounts: accounts::RegisterMerchant {
            merchant_authority: m2.key,
            pool: pool2,
            settlement_account: m2.ata,
            merchant: merchant_pda(&pool2, &m2.key),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
        data: instruction::RegisterMerchant {}.data(),
    };
    ok(s.e.send(ix, &[&m2.kp()]));
    // use pool-2 merchant with pool-1 purchase
    let mut ix = s.e.authorize_ix(&s.cust, &s.merch, 1, 100, 100);
    ix.accounts[5].pubkey = merchant_pda(&pool2, &m2.key);
    ix.accounts[6].pubkey = m2.ata;
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_HAS_ONE);
}

#[test]
fn authorize_to_unregistered_merchant_fails() {
    let mut s = scene(10_000, 5_000);
    let stranger = s.e.actor(0);
    let ix = s.e.authorize_ix(&s.cust, &stranger, 1, 100, 100);
    fails_with(s.e.send(ix, &[&s.cust.kp()]), ACCOUNT_NOT_INITIALIZED);
}

#[test]
fn authorize_without_a_credit_limit_fails() {
    let mut e = Env::new();
    let lp = e.actor(1_000);
    ok(e.deposit(&lp, 1_000));
    let c = e.actor(0);
    let m = e.actor(0);
    ok(e.create_credit(&c));
    ok(e.register_merchant(&m));
    fails_with(e.authorize(&c, &m, 1, 1, 100), CREDIT_LIMIT_EXCEEDED);
}

// ═══════════════════════════ 7. repay ═══════════════════════════════════

#[test]
fn repay_partial_then_full_settles() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let c_before = s.e.token_balance(&s.cust.ata);
    ok(s.e.repay(&s.cust, 1, 400));
    let p = s.e.purchase(&s.cust, 1).unwrap();
    assert_eq!((p.repaid, p.status), (400, ST_ACTIVE));
    assert_eq!(s.e.credit(&s.cust).used, 600);
    assert_eq!(s.e.token_balance(&s.cust.ata), c_before - 400);
    assert_eq!(s.e.vault_balance(), 9_000 + 400);

    ok(s.e.repay(&s.cust, 1, 600));
    let p = s.e.purchase(&s.cust, 1).unwrap();
    assert_eq!((p.repaid, p.status), (1_000, ST_SETTLED));
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 10_000);
}

#[test]
fn repay_invalid_amounts() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    fails_with(s.e.repay(&s.cust, 1, 0), INVALID_AMOUNT);
    fails_with(s.e.repay(&s.cust, 1, 1_001), REPAYMENT_EXCEEDS_DEBT);
    fails_with(s.e.repay(&s.cust, 1, u64::MAX), REPAYMENT_EXCEEDS_DEBT);
    assert_eq!(s.e.purchase(&s.cust, 1).unwrap().repaid, 0);
}

#[test]
fn repay_after_settlement_fails() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 100, 100));
    ok(s.e.repay(&s.cust, 1, 100));
    fails_with(s.e.repay(&s.cust, 1, 1), PURCHASE_NOT_ACTIVE);
    assert_eq!(s.e.credit(&s.cust).used, 0);
}

#[test]
fn repay_needs_funds() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 3_000, 100));
    // drain customer's wallet
    let sink = s.e.actor(0);
    let ix = anchor_spl::token::spl_token::instruction::transfer(
        &spl_token::ID, &s.cust.ata, &sink.ata, &s.cust.key, &[], 1_000_000_000,
    )
    .unwrap();
    ok(s.e.send(ix, &[&s.cust.kp()]));
    fails_with(s.e.repay(&s.cust, 1, 1), SPL_INSUFFICIENT_FUNDS);
}

#[test]
fn repay_someone_elses_purchase_is_rejected() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let other = s.e.actor(1_000_000);
    ok(s.e.create_credit(&other));
    ok(s.e.set_limit(&other, 5_000));
    // other pays with their own credit account but the victim's purchase
    let ix = s.e.repay_ix(&other, &s.cust, 1, 100);
    fails_with(s.e.send(ix, &[&other.kp()]), PURCHASE_CREDIT_MISMATCH);
    // ... or signs as themselves but uses the victim's credit account
    let mut ix = s.e.repay_ix(&s.cust, &s.cust, 1, 100);
    ix.accounts[0].pubkey = other.key;
    ix.accounts[4].pubkey = other.ata;
    fails_with(s.e.send(ix, &[&other.kp()]), UNAUTHORIZED);
    assert_eq!(s.e.purchase(&s.cust, 1).unwrap().repaid, 0);
}

#[test]
fn repay_from_someone_elses_token_account_is_rejected() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let victim = s.e.actor(9_999);
    let mut ix = s.e.repay_ix(&s.cust, &s.cust, 1, 100);
    ix.accounts[4].pubkey = victim.ata;
    fails_with(s.e.send(ix, &[&s.cust.kp()]), INVALID_SETTLEMENT_ACCOUNT);
    assert_eq!(s.e.token_balance(&victim.ata), 9_999);
}

#[test]
fn repay_into_a_fake_vault_is_rejected() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let fake = Pubkey::new_unique();
    put_token(&mut s.e.svm, fake, s.e.mint, s.cust.key, 0);
    let mut ix = s.e.repay_ix(&s.cust, &s.cust, 1, 100);
    ix.accounts[5].pubkey = fake;
    fails_with(s.e.send(ix, &[&s.cust.kp()]), CONSTRAINT_ADDRESS);
}

#[test]
fn repay_frees_limit_for_new_purchases() {
    let mut s = scene(10_000, 1_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    fails_with(s.e.authorize(&s.cust, &s.merch, 2, 1, 100), CREDIT_LIMIT_EXCEEDED);
    ok(s.e.repay(&s.cust, 1, 250));
    ok(s.e.authorize(&s.cust, &s.merch, 2, 250, 100));
    fails_with(s.e.authorize(&s.cust, &s.merch, 3, 1, 100), CREDIT_LIMIT_EXCEEDED);
}

#[test]
fn repay_is_allowed_after_due_date() {
    // The program has no late-fee / delinquency logic; paying late must still work.
    let mut s = scene(10_000, 5_000);
    s.e.set_clock(1_000_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 500, 60));
    s.e.set_clock(1_000_000 + 10_000);
    ok(s.e.repay(&s.cust, 1, 500));
    assert_eq!(s.e.purchase(&s.cust, 1).unwrap().status, ST_SETTLED);
}

// ═══════════════════ 8. refund_purchase / cancel_purchase ═══════════════

#[test]
fn merchant_partial_then_full_refund() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let m_before = s.e.token_balance(&s.merch.ata);
    ok(s.e.refund(&s.merch, &s.cust, 1, 300));
    let p = s.e.purchase(&s.cust, 1).unwrap();
    assert_eq!((p.repaid, p.status), (300, ST_ACTIVE));
    assert_eq!(s.e.credit(&s.cust).used, 700);
    assert_eq!(s.e.token_balance(&s.merch.ata), m_before - 300);
    assert_eq!(s.e.vault_balance(), 9_000 + 300);
    ok(s.e.refund(&s.merch, &s.cust, 1, 700));
    let p = s.e.purchase(&s.cust, 1).unwrap();
    assert_eq!((p.repaid, p.status), (1_000, ST_REFUNDED));
    assert_eq!(s.e.credit(&s.cust).used, 0);
}

#[test]
fn cancel_refunds_exactly_the_outstanding_balance() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    ok(s.e.repay(&s.cust, 1, 400));
    let m_before = s.e.token_balance(&s.merch.ata);
    ok(s.e.cancel(&s.merch, &s.cust, 1));
    assert_eq!(s.e.token_balance(&s.merch.ata), m_before - 600);
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 10_000);
    let p = s.e.purchase(&s.cust, 1).unwrap();
    assert_eq!(p.repaid, 1_000);
    assert!(p.status == ST_REFUNDED || p.status == ST_SETTLED);
}

#[test]
fn refund_bounds_and_state_guards() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    fails_with(s.e.refund(&s.merch, &s.cust, 1, 0), INVALID_AMOUNT);
    fails_with(s.e.refund(&s.merch, &s.cust, 1, 1_001), REFUND_EXCEEDS_DEBT);
    ok(s.e.repay(&s.cust, 1, 1_000));
    fails_with(s.e.refund(&s.merch, &s.cust, 1, 1), PURCHASE_NOT_ACTIVE);
    fails_with(s.e.cancel(&s.merch, &s.cust, 1), PURCHASE_NOT_ACTIVE);
}

#[test]
fn refund_after_full_refund_fails() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 100, 100));
    ok(s.e.cancel(&s.merch, &s.cust, 1));
    fails_with(s.e.cancel(&s.merch, &s.cust, 1), PURCHASE_NOT_ACTIVE);
    fails_with(s.e.refund(&s.merch, &s.cust, 1, 1), PURCHASE_NOT_ACTIVE);
}

#[test]
fn refund_needs_merchant_funds() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let sink = s.e.actor(0);
    let bal = s.e.token_balance(&s.merch.ata);
    let ix = anchor_spl::token::spl_token::instruction::transfer(
        &spl_token::ID, &s.merch.ata, &sink.ata, &s.merch.key, &[], bal,
    )
    .unwrap();
    ok(s.e.send(ix, &[&s.merch.kp()]));
    fails_with(s.e.refund(&s.merch, &s.cust, 1, 1), SPL_INSUFFICIENT_FUNDS);
    fails_with(s.e.cancel(&s.merch, &s.cust, 1), SPL_INSUFFICIENT_FUNDS);
}

#[test]
fn only_the_purchases_merchant_can_refund() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    // second registered merchant tries to cancel merchant #1's purchase
    let m2 = s.e.actor(1_000_000);
    ok(s.e.register_merchant(&m2));
    let ix = s.e.refund_ix(&m2, &s.cust, 1, Some(10));
    fails_with(s.e.send(ix, &[&m2.kp()]), UNAUTHORIZED);
    let ix = s.e.refund_ix(&m2, &s.cust, 1, None);
    fails_with(s.e.send(ix, &[&m2.kp()]), UNAUTHORIZED);
    // customer cannot refund their own purchase (not a merchant)
    let ix = s.e.refund_ix(&s.cust, &s.cust, 1, Some(10));
    fails(s.e.send(ix, &[&s.cust.kp()]));
    // merchant authority mismatch: m2 signs but passes merchant #1 account
    let mut ix = s.e.refund_ix(&s.merch, &s.cust, 1, Some(10));
    ix.accounts[0].pubkey = m2.key;
    fails_with(s.e.send(ix, &[&m2.kp()]), UNAUTHORIZED);
    assert_eq!(s.e.purchase(&s.cust, 1).unwrap().repaid, 0);
}

#[test]
fn refund_with_mismatched_credit_account_is_rejected() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let other = s.e.actor(0);
    ok(s.e.create_credit(&other));
    let mut ix = s.e.refund_ix(&s.merch, &s.cust, 1, Some(10));
    ix.accounts[2].pubkey = credit_pda(&s.e.pool, &other.key);
    fails_with(s.e.send(ix, &[&s.merch.kp()]), PURCHASE_CREDIT_MISMATCH);
}

#[test]
fn refund_into_fake_vault_or_wrong_source_is_rejected() {
    let mut s = scene(10_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    let fake = Pubkey::new_unique();
    put_token(&mut s.e.svm, fake, s.e.mint, s.merch.key, 0);
    let mut ix = s.e.refund_ix(&s.merch, &s.cust, 1, Some(10));
    ix.accounts[6].pubkey = fake; // vault
    fails_with(s.e.send(ix, &[&s.merch.kp()]), CONSTRAINT_ADDRESS);
    let other = s.e.actor(1_000);
    let mut ix = s.e.refund_ix(&s.merch, &s.cust, 1, Some(10));
    ix.accounts[5].pubkey = other.ata; // merchant_source
    fails_with(s.e.send(ix, &[&s.merch.kp()]), INVALID_SETTLEMENT_ACCOUNT);
}

// ═══════════════════ 9. lifecycle / accounting invariants ═══════════════

#[test]
fn full_lifecycle_conserves_tokens() {
    let mut s = scene(50_000, 20_000);
    let total = |s: &Scene| {
        s.e.vault_balance() + s.e.token_balance(&s.cust.ata) + s.e.token_balance(&s.merch.ata)
    };
    let before = total(&s);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 7_000, 100));
    ok(s.e.authorize(&s.cust, &s.merch, 2, 3_000, 100));
    ok(s.e.repay(&s.cust, 1, 2_500));
    ok(s.e.refund(&s.merch, &s.cust, 2, 1_000));
    ok(s.e.cancel(&s.merch, &s.cust, 1));
    ok(s.e.repay(&s.cust, 2, 2_000));
    assert_eq!(total(&s), before, "tokens must be conserved");
    assert_eq!(s.e.credit(&s.cust).used, 0);
    assert_eq!(s.e.vault_balance(), 50_000);
}

#[test]
fn many_purchases_share_one_limit() {
    let mut s = scene(1_000_000, 1_000);
    for i in 0..10u64 {
        ok(s.e.authorize(&s.cust, &s.merch, i, 100, 100));
    }
    fails_with(s.e.authorize(&s.cust, &s.merch, 99, 1, 100), CREDIT_LIMIT_EXCEEDED);
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
    for i in 0..10u64 {
        ok(s.e.repay(&s.cust, i, 100));
    }
    assert_eq!(s.e.credit(&s.cust).used, 0);
}

#[test]
fn two_customers_are_isolated() {
    let mut s = scene(100_000, 1_000);
    let c2 = s.e.actor(1_000_000);
    ok(s.e.create_credit(&c2));
    ok(s.e.set_limit(&c2, 500));
    ok(s.e.authorize(&s.cust, &s.merch, 1, 1_000, 100));
    ok(s.e.authorize(&c2, &s.merch, 1, 500, 100)); // same id, different credit PDA
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
    assert_eq!(s.e.credit(&c2).used, 500);
    ok(s.e.repay(&c2, 1, 500));
    assert_eq!(s.e.credit(&s.cust).used, 1_000);
    assert_eq!(s.e.purchase(&s.cust, 1).unwrap().repaid, 0);
}

#[test]
fn admin_withdrawing_funds_blocks_new_purchases_but_not_repayment() {
    let mut s = scene(1_000, 5_000);
    ok(s.e.authorize(&s.cust, &s.merch, 1, 600, 100));
    let dest = s.e.actor(0);
    ok(s.e.withdraw(dest.ata, 400)); // drain what's left
    fails_with(s.e.authorize(&s.cust, &s.merch, 2, 1, 100), SPL_INSUFFICIENT_FUNDS);
    ok(s.e.repay(&s.cust, 1, 600));
    assert_eq!(s.e.vault_balance(), 600);
}

#[test]
fn cloned_failed_tx_leaves_no_partial_state() {
    // authorize that fails at the token transfer must not leave a purchase PDA behind.
    let mut s = scene(10, 5_000);
    fails(s.e.authorize(&s.cust, &s.merch, 5, 11, 100));
    assert!(s.e.purchase(&s.cust, 5).is_none());
    // and the id is still usable afterwards
    ok(s.e.authorize(&s.cust, &s.merch, 5, 10, 100));
}

// ═══════════════════════ 10. model-based fuzzer ═════════════════════════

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
    /// Biased amount: small, boundary-ish and sometimes huge.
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
    amount: u64,
    repaid: u64,
    status: u8,
}

struct Model {
    vault: u64,
    cust_bal: Vec<u64>,
    merch_bal: Vec<u64>,
    lp_bal: u64,
    admin_bal: u64,
    limit: Vec<u64>,
    used: Vec<u64>,
    purchases: Vec<MPurchase>,
}

impl Model {
    fn find(&self, cust: usize, id: u64) -> Option<usize> {
        self.purchases.iter().position(|p| p.cust == cust && p.id == id)
    }
}

fn run_fuzz(seed: u64, steps: usize) {
    const NC: usize = 3;
    const NM: usize = 2;
    let mut rng = Rng(seed | 1);
    let mut e = Env::new();
    e.set_clock(1_700_000_000);

    let lp = e.actor(1_000_000);
    let admin_dest = e.actor(0);
    let custs: Vec<Actor> = (0..NC).map(|_| e.actor(50_000)).collect();
    let merchs: Vec<Actor> = (0..NM).map(|_| e.actor(50_000)).collect();
    for c in &custs {
        ok(e.create_credit(c));
    }
    for m in &merchs {
        ok(e.register_merchant(m));
    }
    let mut m = Model {
        vault: 0,
        cust_bal: vec![50_000; NC],
        merch_bal: vec![50_000; NM],
        lp_bal: 1_000_000,
        admin_bal: 0,
        limit: vec![0; NC],
        used: vec![0; NC],
        purchases: vec![],
    };
    let total_tokens = 1_000_000 + 50_000 * (NC + NM) as u64;
    let mut next_id = vec![1u64; NC];

    for step in 0..steps {
        let op = rng.below(100);
        let ctx = format!("seed={seed} step={step} op={op}");
        match op {
            // deposit
            0..=7 => {
                let amt = rng.amount(m.lp_bal);
                let exp_ok = amt > 0 && amt <= m.lp_bal;
                let r = e.deposit(&lp, amt);
                assert_eq!(r.is_ok(), exp_ok, "deposit {amt}: {ctx} {:?}", r);
                if exp_ok {
                    m.vault += amt;
                    m.lp_bal -= amt;
                }
            }
            // admin withdraw
            8..=11 => {
                let amt = rng.amount(m.vault);
                let exp_ok = amt > 0 && amt <= m.vault;
                let r = e.withdraw(admin_dest.ata, amt);
                assert_eq!(r.is_ok(), exp_ok, "withdraw {amt}: {ctx} {:?}", r);
                if exp_ok {
                    m.vault -= amt;
                    m.admin_bal += amt;
                }
            }
            // set limit
            12..=19 => {
                let c = rng.pick(NC);
                let lim = match rng.below(4) {
                    0 => m.used[c],
                    1 => m.used[c].saturating_sub(1),
                    2 => rng.below(10_000),
                    _ => m.used[c] + rng.below(5_000),
                };
                let exp_ok = lim >= m.used[c];
                let r = e.set_limit(&custs[c], lim);
                assert_eq!(r.is_ok(), exp_ok, "set_limit {lim}: {ctx} {:?}", r);
                if exp_ok {
                    m.limit[c] = lim;
                }
            }
            // authorize
            20..=49 => {
                let c = rng.pick(NC);
                let mi = rng.pick(NM);
                let headroom = m.limit[c].saturating_sub(m.used[c]);
                let amt = rng.amount(headroom.min(m.vault));
                let term: i64 = match rng.below(8) {
                    0 => 0,
                    1 => -5,
                    _ => 1 + rng.below(1_000_000) as i64,
                };
                // 1 in 12 tries to reuse an existing id
                let id = if rng.below(12) == 0 && next_id[c] > 1 {
                    1 + rng.below(next_id[c] - 1)
                } else {
                    next_id[c]
                };
                let reuse = m.find(c, id).is_some();
                let exp_ok = amt > 0
                    && term > 0
                    && m.used[c].checked_add(amt).map_or(false, |n| n <= m.limit[c])
                    && amt <= m.vault
                    && !reuse;
                let r = e.authorize(&custs[c], &merchs[mi], id, amt, term);
                assert_eq!(r.is_ok(), exp_ok, "authorize c{c} m{mi} id{id} amt{amt} term{term}: {ctx} {:?}", r);
                if exp_ok {
                    m.vault -= amt;
                    m.merch_bal[mi] += amt;
                    m.used[c] += amt;
                    m.purchases.push(MPurchase { cust: c, merch: mi, id, amount: amt, repaid: 0, status: ST_ACTIVE });
                    if id == next_id[c] {
                        next_id[c] += 1;
                    }
                    let p = e.purchase(&custs[c], id).unwrap();
                    assert_eq!(p.due, e.now() + term, "due date: {ctx}");
                } else if id == next_id[c] {
                    assert!(e.purchase(&custs[c], id).is_none(), "ghost purchase: {ctx}");
                }
            }
            // repay
            50..=69 => {
                if m.purchases.is_empty() {
                    continue;
                }
                let i = rng.pick(m.purchases.len());
                let p = m.purchases[i].clone();
                let out = p.amount - p.repaid;
                let amt = rng.amount(out);
                // 1 in 10: a different customer tries to pay (must always fail)
                let payer = if rng.below(10) == 0 { (p.cust + 1) % NC } else { p.cust };
                let exp_ok = payer == p.cust
                    && amt > 0
                    && p.status == ST_ACTIVE
                    && amt <= out
                    && amt <= m.cust_bal[payer];
                let ix = e.repay_ix(&custs[payer], &custs[p.cust], p.id, amt);
                let r = e.send(ix, &[&custs[payer].kp()]);
                assert_eq!(r.is_ok(), exp_ok, "repay payer{payer} p{:?} amt{amt}: {ctx} {:?}", p, r);
                if exp_ok {
                    m.cust_bal[payer] -= amt;
                    m.vault += amt;
                    m.used[p.cust] -= amt;
                    let q = &mut m.purchases[i];
                    q.repaid += amt;
                    if q.repaid == q.amount {
                        q.status = ST_SETTLED;
                    }
                }
            }
            // refund / cancel
            70..=89 => {
                if m.purchases.is_empty() {
                    continue;
                }
                let i = rng.pick(m.purchases.len());
                let p = m.purchases[i].clone();
                let out = p.amount - p.repaid;
                // 1 in 8: the wrong merchant tries (must always fail)
                let who = if rng.below(8) == 0 { (p.merch + 1) % NM } else { p.merch };
                let cancel = rng.below(3) == 0;
                if cancel {
                    let exp_ok = who == p.merch && out > 0 && p.status == ST_ACTIVE && out <= m.merch_bal[who];
                    let ix = e.refund_ix(&merchs[who], &custs[p.cust], p.id, None);
                    let r = e.send(ix, &[&merchs[who].kp()]);
                    assert_eq!(r.is_ok(), exp_ok, "cancel who{who} p{:?}: {ctx} {:?}", p, r);
                    if exp_ok {
                        m.merch_bal[who] -= out;
                        m.vault += out;
                        m.used[p.cust] -= out;
                        let q = &mut m.purchases[i];
                        q.repaid = q.amount;
                        q.status = ST_REFUNDED;
                    }
                } else {
                    let amt = rng.amount(out);
                    let exp_ok = who == p.merch
                        && amt > 0
                        && p.status == ST_ACTIVE
                        && amt <= out
                        && amt <= m.merch_bal[who];
                    let ix = e.refund_ix(&merchs[who], &custs[p.cust], p.id, Some(amt));
                    let r = e.send(ix, &[&merchs[who].kp()]);
                    assert_eq!(r.is_ok(), exp_ok, "refund who{who} p{:?} amt{amt}: {ctx} {:?}", p, r);
                    if exp_ok {
                        m.merch_bal[who] -= amt;
                        m.vault += amt;
                        m.used[p.cust] -= amt;
                        let q = &mut m.purchases[i];
                        q.repaid += amt;
                        if q.repaid == q.amount {
                            q.status = ST_REFUNDED;
                        }
                    }
                }
            }
            // time passes
            _ => {
                let t = e.now() + 1 + rng.below(5_000_000) as i64;
                e.set_clock(t);
            }
        }

        // ── full-state reconciliation after EVERY step ─────────────────
        assert_eq!(e.vault_balance(), m.vault, "vault: {ctx}");
        assert_eq!(e.token_balance(&lp.ata), m.lp_bal, "lp: {ctx}");
        assert_eq!(e.token_balance(&admin_dest.ata), m.admin_bal, "admin: {ctx}");
        for (i, c) in custs.iter().enumerate() {
            assert_eq!(e.token_balance(&c.ata), m.cust_bal[i], "cust{i} balance: {ctx}");
            let cs = e.credit(c);
            assert_eq!(cs.used, m.used[i], "cust{i} used: {ctx}");
            assert_eq!(cs.limit, m.limit[i], "cust{i} limit: {ctx}");
            // invariants independent of the model
            assert!(cs.used <= cs.limit, "used > limit for cust{i}: {ctx}");
            let debt: u64 = m.purchases.iter().filter(|p| p.cust == i).map(|p| p.amount - p.repaid).sum();
            assert_eq!(cs.used, debt, "used != sum(outstanding) for cust{i}: {ctx}");
        }
        for (i, mm) in merchs.iter().enumerate() {
            assert_eq!(e.token_balance(&mm.ata), m.merch_bal[i], "merch{i} balance: {ctx}");
        }
        let sum = e.vault_balance()
            + e.token_balance(&lp.ata)
            + e.token_balance(&admin_dest.ata)
            + custs.iter().map(|c| e.token_balance(&c.ata)).sum::<u64>()
            + merchs.iter().map(|c| e.token_balance(&c.ata)).sum::<u64>();
        assert_eq!(sum, total_tokens, "token conservation: {ctx}");
        for p in &m.purchases {
            let on = e.purchase(&custs[p.cust], p.id).expect("purchase vanished");
            assert_eq!((on.amount, on.repaid, on.status), (p.amount, p.repaid, p.status), "purchase {:?}: {ctx}", p);
            assert!(on.repaid <= on.amount);
        }
    }
}

#[test]
fn fuzz_seed_1() { run_fuzz(0x9E3779B97F4A7C15, 600); }
#[test]
fn fuzz_seed_2() { run_fuzz(0xD1B54A32D192ED03, 600); }
#[test]
fn fuzz_seed_3() { run_fuzz(0xA24BAED4963EE407, 600); }
#[test]
fn fuzz_seed_4() { run_fuzz(0x1234567, 600); }
#[test]
fn fuzz_seed_5() { run_fuzz(0xDEADBEEFCAFE, 600); }
#[test]
fn fuzz_seed_6() { run_fuzz(0x0BAD5EED, 600); }
#[test]
fn fuzz_seed_7() { run_fuzz(0xFEEDFACE, 600); }
#[test]
fn fuzz_seed_8() { run_fuzz(0x5555AAAA, 600); }

/// Longer soak run: `cargo test --test brute fuzz_soak -- --ignored`.
/// Tune with SOAK_SEEDS (default 10) and SOAK_STEPS (default 1000).
#[test]
#[ignore]
fn fuzz_soak() {
    let seeds: u64 = std::env::var("SOAK_SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(10);
    let steps: usize = std::env::var("SOAK_STEPS").ok().and_then(|v| v.parse().ok()).unwrap_or(1_000);
    for s in 0..seeds {
        run_fuzz(0x9E3779B97F4A7C15u64.wrapping_mul(s + 11), steps);
    }
}