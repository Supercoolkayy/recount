#![no_std]
//! Testnet fixture only. Intentionally not a production token or SEP-41 implementation.
#[cfg(not(feature = "current"))]
use soroban_sdk::BytesN;
use soroban_sdk::{Address, Env, contract, contractevent, contractimpl, symbol_short};

#[contract]
pub struct Probe;

fn read(env: &Env, who: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&(symbol_short!("Balance"), who.clone()))
        .unwrap_or(0)
}

fn write(env: &Env, who: &Address, value: i128) {
    env.storage()
        .persistent()
        .set(&(symbol_short!("Balance"), who.clone()), &value);
}

// An explicit instance write makes the executing code version visible in
// each mutating operation's metadata. balance() remains read only.
fn advance(env: &Env) {
    let store = env.storage().instance();
    let key = symbol_short!("Revision");
    let n: u32 = store.get(&key).unwrap();
    store.set(&key, &n.checked_add(1).unwrap());
}

#[contractimpl]
impl Probe {
    pub fn balance(env: Env, holder: Address) -> i128 {
        read(&env, &holder)
    }
}

#[cfg(not(feature = "current"))]
mod v1 {
    use super::*;

    #[contractevent(topics = ["mint_event"], data_format = "single-value")]
    struct LegacyMint {
        #[topic]
        to: Address,
        amount: i128,
    }

    #[contractevent(topics = ["mint"], data_format = "single-value")]
    struct StandardMint {
        #[topic]
        to: Address,
        amount: i128,
    }

    fn require_admin(env: &Env) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&symbol_short!("Admin"))
            .unwrap();
        admin.require_auth();
    }

    #[contractimpl]
    impl Probe {
        pub fn __constructor(env: Env, admin: Address) {
            let store = env.storage().instance();
            store.set(&symbol_short!("Admin"), &admin);
            store.set(&symbol_short!("Revision"), &0_u32);
        }

        pub fn seed(env: Env, to: Address, amount: i128, legacy: bool) {
            require_admin(&env);
            let store = env.storage().instance();
            assert!(amount > 0 && !store.has(&symbol_short!("Seeded")) && read(&env, &to) == 0);
            store.set(&symbol_short!("Seeded"), &true);
            advance(&env);
            write(&env, &to, amount);
            if legacy {
                LegacyMint { to, amount }.publish(&env);
            } else {
                StandardMint { to, amount }.publish(&env);
            }
        }

        pub fn upgrade(env: Env, wasm_hash: BytesN<32>) {
            require_admin(&env);
            assert!(env.storage().instance().has(&symbol_short!("Seeded")));
            advance(&env);
            env.deployer().update_current_contract_wasm(wasm_hash);
        }
    }
}

#[cfg(feature = "current")]
mod v2 {
    use super::*;

    #[contractevent(topics = ["transfer"], data_format = "single-value")]
    struct Transfer {
        #[topic]
        from: Address,
        #[topic]
        to: Address,
        amount: i128,
    }

    #[contractimpl]
    impl Probe {
        pub fn send(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            let prior = read(&env, &from);
            assert!(from != to && amount > 0 && amount <= prior);
            let received = read(&env, &to).checked_add(amount).unwrap();
            advance(&env);
            write(&env, &from, prior.checked_sub(amount).unwrap());
            write(&env, &to, received);
            Transfer { from, to, amount }.publish(&env);
        }
    }
}
