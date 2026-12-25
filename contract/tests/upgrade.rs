//! Exercise the two packaged Wasm files, including a same-address upgrade.
use soroban_sdk::{
    Address, BytesN, Env, IntoVal, Symbol, TryFromVal, contractclient, symbol_short,
    testutils::{Address as _, EnvTestConfig, Events as _},
};

const BEFORE: &[u8] = include_bytes!("../legacy.wasm");
const AFTER: &[u8] = include_bytes!("../current.wasm");

#[contractclient(name = "Client")]
pub trait Interface {
    fn balance(env: Env, holder: Address) -> i128;
    fn seed(env: Env, to: Address, amount: i128, legacy: bool);
    fn upgrade(env: Env, wasm_hash: BytesN<32>);
    fn send(env: Env, from: Address, to: Address, amount: i128);
}

fn setup() -> (Env, Address, Address, Address, Address, BytesN<32>) {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let admin = Address::generate(&env);
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let id = env.register(BEFORE, (admin.clone(),));
    let hash = env.deployer().upload_contract_wasm(AFTER);
    (env, id, admin, a, b, hash)
}

fn revision(env: &Env, id: &Address) -> u32 {
    env.as_contract(id, || {
        env.storage()
            .instance()
            .get(&symbol_short!("Revision"))
            .unwrap()
    })
}

fn run(legacy: bool) {
    let (e, id, admin, a, b, hash) = setup();
    let client = Client::new(&e, &id);
    assert_eq!(client.balance(&a), 0);
    client.mock_all_auths().seed(&a, &100, &legacy);
    assert_eq!(e.auths().len(), 1);
    assert_eq!(e.auths()[0].0, admin);
    let (contract, topics, data) = e.events().all().last().unwrap();
    assert_eq!(contract, id);
    let expected = if legacy { "mint_event" } else { "mint" };
    assert_eq!(topics.len(), 2);
    assert_eq!(
        Symbol::try_from_val(&e, &topics.get(0).unwrap()).unwrap(),
        Symbol::new(&e, expected)
    );
    assert_eq!(
        Address::try_from_val(&e, &topics.get(1).unwrap()).unwrap(),
        a
    );
    let opening = i128::try_from_val(&e, &data).unwrap();
    assert_eq!(opening, 100);
    let seen_opening = if topics
        .get(0)
        .and_then(|topic| Symbol::try_from_val(&e, &topic).ok())
        == Some(symbol_short!("mint"))
    {
        opening
    } else {
        0
    };
    assert_eq!(revision(&e, &id), 1);

    client.mock_all_auths().upgrade(&hash);
    assert_eq!(e.auths()[0].0, admin);
    assert_eq!(revision(&e, &id), 2);
    assert_eq!(client.balance(&a), 100);
    assert_eq!(client.balance(&b), 0);
    assert!(client.mock_all_auths().try_seed(&b, &1, &false).is_err());

    // The administrator cannot transfer on behalf of the holder.
    assert!(
        client
            .mock_auths(&[soroban_sdk::testutils::MockAuth {
                address: &admin,
                invoke: &soroban_sdk::testutils::MockAuthInvoke {
                    contract: &id,
                    fn_name: "send",
                    args: (&a, &b, 25i128).into_val(&e),
                    sub_invokes: &[],
                }
            }])
            .try_send(&a, &b, &25)
            .is_err()
    );

    assert_eq!(revision(&e, &id), 2);
    client.mock_all_auths().send(&a, &b, &25);
    assert_eq!(e.auths().len(), 1);
    assert_eq!(e.auths()[0].0, a);
    let (contract, topics, data) = e.events().all().last().unwrap();
    assert_eq!(contract, id);
    assert_eq!(topics.len(), 3);
    assert_eq!(
        Symbol::try_from_val(&e, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("transfer")
    );
    assert_eq!(
        Address::try_from_val(&e, &topics.get(1).unwrap()).unwrap(),
        a
    );
    assert_eq!(
        Address::try_from_val(&e, &topics.get(2).unwrap()).unwrap(),
        b
    );
    let first = i128::try_from_val(&e, &data).unwrap();
    assert_eq!(first, 25);
    assert_eq!((client.balance(&a), client.balance(&b)), (75, 25));
    assert_eq!(revision(&e, &id), 3);

    client.mock_all_auths().send(&a, &b, &10);
    let (_, topics, data) = e.events().all().last().unwrap();
    assert_eq!(
        Symbol::try_from_val(&e, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("transfer")
    );
    let second = i128::try_from_val(&e, &data).unwrap();
    assert_eq!(second, 10);
    assert_eq!((client.balance(&a), client.balance(&b)), (65, 35));
    assert_eq!(revision(&e, &id), 4);
    assert_eq!(seen_opening - first - second, if legacy { -35 } else { 65 });
    assert_eq!(opening - first - second, client.balance(&a));
}

#[test]
fn changed_topics_preserve_storage() {
    run(true)
}
#[test]
fn standard_topics_preserve_storage() {
    run(false)
}

#[test]
fn no_unauthorized_or_repeated_mint_or_upgrade() {
    let (e, id, _, a, b, hash) = setup();
    let client = Client::new(&e, &id);
    assert!(client.try_seed(&a, &5, &true).is_err());
    assert!(client.mock_all_auths().try_upgrade(&hash).is_err());
    for amount in [-1, 0] {
        assert!(
            client
                .mock_all_auths()
                .try_seed(&a, &amount, &true)
                .is_err()
        );
    }
    assert_eq!(revision(&e, &id), 0);
    client.mock_all_auths().seed(&a, &100, &true);
    assert!(client.mock_all_auths().try_seed(&b, &1, &false).is_err());
    assert!(client.mock_auths(&[]).try_upgrade(&hash).is_err());
    assert_eq!((client.balance(&a), client.balance(&b)), (100, 0));
    assert_eq!(revision(&e, &id), 1);
}

#[test]
fn invalid_transfers_are_atomic() {
    let (e, id, _, a, b, hash) = setup();
    let client = Client::new(&e, &id);
    client.mock_all_auths().seed(&a, &100, &true);
    client.mock_all_auths().upgrade(&hash);
    for amount in [-1, 0, 101, i128::MAX] {
        assert!(client.mock_all_auths().try_send(&a, &b, &amount).is_err());
    }
    assert!(client.mock_all_auths().try_send(&a, &a, &1).is_err());
    assert_eq!((client.balance(&a), client.balance(&b)), (100, 0));
    assert_eq!(revision(&e, &id), 2);
    client.mock_all_auths().send(&a, &b, &100);
    client.mock_all_auths().send(&b, &a, &10);
    assert_eq!((client.balance(&a), client.balance(&b)), (10, 90));
    assert_eq!(revision(&e, &id), 4);
}
