#![cfg(test)]

use super::*;
use soroban_sdk::Env;

#[test]
fn version_returns_one() {
    let env = Env::default();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);

    assert_eq!(client.version(), 1);
}
