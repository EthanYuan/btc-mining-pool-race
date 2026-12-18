use molecule::prelude::*;
use race_judge::{packed, Error, PoolMap, StrippedTransaction, MAX_MAP_BYTES};

const A: &[u8] = &[0x51];
const B: &[u8] = &[0x52];
const C: &[u8] = &[0x53];
const UNKNOWN: &[u8] = &[0x54];

fn bytes(data: &[u8]) -> packed::Bytes {
    packed::Bytes::new_builder()
        .set(data.iter().copied().map(Into::into).collect())
        .build()
}

fn map_with_name(options: &[&[&[u8]]], first_name: &[u8]) -> Vec<u8> {
    let rules = options.iter().enumerate().map(|(i, scripts)| {
        let scripts = packed::BytesVec::new_builder()
            .set(scripts.iter().map(|s| bytes(s)).collect())
            .build();
        packed::PoolRule::new_builder()
            .name(bytes(if i == 0 { first_name } else { b"second" }))
            .tags(packed::BytesVec::new_builder().push(bytes(b"tag")).build())
            .scripts(scripts)
            .build()
    });
    packed::PoolMap::new_builder()
        .set(rules.collect())
        .build()
        .as_slice()
        .to_vec()
}

fn map(options: &[&[&[u8]]]) -> Vec<u8> {
    map_with_name(options, b"first")
}

// Small base-serialized coinbases for values and payout splits missing from the mined fixtures.
fn coinbase(outputs: &[(u64, &[u8])]) -> Vec<u8> {
    let mut tx = vec![1, 0, 0, 0, 1];
    tx.extend([0; 32]);
    tx.extend(u32::MAX.to_le_bytes());
    tx.push(8);
    tx.extend(b"test tag");
    tx.extend(u32::MAX.to_le_bytes());
    tx.push(outputs.len().try_into().unwrap());
    for &(value, script) in outputs {
        tx.extend(value.to_le_bytes());
        tx.push(script.len().try_into().unwrap());
        tx.extend(script);
    }
    tx.extend(0u32.to_le_bytes());
    tx
}

fn result(map: &PoolMap<'_>, outputs: &[(u64, &[u8])]) -> Result<Option<u8>, Error> {
    let raw = coinbase(outputs);
    map.winner(&StrippedTransaction::parse(&raw).unwrap())
}

#[test]
fn r_19_validates_each_registered_script_and_the_exact_map_size() {
    for options in [vec![&[A, A][..], &[B][..]], vec![&[A][..], &[B, A][..]]] {
        assert_eq!(
            PoolMap::parse(&map(&options), 2).unwrap_err(),
            Error::DuplicateScript
        );
    }
    assert_eq!(
        PoolMap::parse(&map(&[&[], &[B]]), 2).unwrap_err(),
        Error::EmptyOption
    );
    assert_eq!(
        PoolMap::parse(&map(&[&[A]]), 1).unwrap_err(),
        Error::PoolCount
    );
    assert_eq!(
        PoolMap::parse(&map(&[&[A], &[B]]), 3).unwrap_err(),
        Error::PoolCount
    );
    assert_eq!(
        PoolMap::parse(&map(&[&[A], &[B], &[C]]), 2).unwrap_err(),
        Error::PoolCount
    );
    let max_options: Vec<_> = (0u8..33).map(|i| [i]).collect();
    let scripts: Vec<_> = max_options.iter().map(|s| [s.as_slice()]).collect();
    let opts: Vec<_> = scripts.iter().map(|s| s.as_slice()).collect();
    let field = map(&opts[..32]);
    let parsed = PoolMap::parse(&field, 32).unwrap();
    for i in 0..32 {
        assert_eq!(result(&parsed, &[(90, &[i]), (10, &[32])]), Ok(Some(i)));
        assert_eq!(result(&parsed, &[(89, &[i]), (11, &[32])]), Ok(None));
    }
    assert_eq!(
        PoolMap::parse(&map(&opts), 33).unwrap_err(),
        Error::PoolCount
    );
    let options = [&[A][..], &[B][..]];
    let padding = MAX_MAP_BYTES - map_with_name(&options, b"").len();
    let exact = map_with_name(&options, &vec![b'n'; padding]);
    assert_eq!(exact.len(), MAX_MAP_BYTES);
    PoolMap::parse(&exact, 2).unwrap();
    assert_eq!(
        PoolMap::parse(&map_with_name(&options, &vec![b'n'; padding + 1]), 2).unwrap_err(),
        Error::MapTooLarge
    );
    assert_eq!(
        PoolMap::parse(&exact[..exact.len() - 1], 2).unwrap_err(),
        Error::InvalidEncoding
    );
}

#[test]
fn r_20_r_21_r_22_r_24_count_all_outputs_for_all_scripts_of_each_option() {
    let raw = map(&[&[A, C], &[B]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    assert_eq!(result(&pools, &[(100, B)]), Ok(Some(1)));
    assert_eq!(result(&pools, &[(100, UNKNOWN)]), Ok(None));
    assert_eq!(result(&pools, &[(95, A), (5, B)]), Ok(Some(0)));
    assert_eq!(
        result(&pools, &[(30, A), (25, C), (35, A), (10, UNKNOWN)]),
        Ok(Some(0))
    );
    assert_eq!(result(&pools, &[(60, A), (40, B)]), Ok(None));
    assert_eq!(result(&pools, &[(50, A), (50, UNKNOWN)]), Ok(None));
}

#[test]
fn r_23_splitting_the_reward_does_not_make_the_largest_output_the_winner() {
    let raw = map(&[&[A], &[B]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    let mut outputs = vec![(5, A); 19];
    outputs.push((15, B));
    assert_eq!(result(&pools, &outputs), Ok(None));
}

#[test]
fn r_88_r_89_zero_exactly_nine_tenths_and_one_satoshi_below() {
    let raw = map(&[&[A], &[B]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    assert_eq!(result(&pools, &[(0, A), (0, B)]), Ok(None));
    assert_eq!(result(&pools, &[(90, A), (10, UNKNOWN)]), Ok(Some(0)));
    assert_eq!(result(&pools, &[(89, A), (11, UNKNOWN)]), Ok(None));
    assert_eq!(result(&pools, &[(89, A), (10, UNKNOWN)]), Ok(None));
    for total in (100u64..110).chain([2_100_000_000_000_000, u64::MAX]) {
        let required = (9 * u128::from(total)).div_ceil(10) as u64;
        for (registered, expected) in [(required - 1, None), (required, Some(1))] {
            assert_eq!(
                result(&pools, &[(registered, B), (total - registered, UNKNOWN)]),
                Ok(expected)
            );
        }
    }
    assert_eq!(result(&pools, &[(u64::MAX, B)]), Ok(Some(1)));
    assert_eq!(
        result(&pools, &[(u64::MAX, B), (1, UNKNOWN)]),
        Err(Error::AmountOverflow)
    );
    assert_eq!(
        result(&pools, &[(u64::MAX, B), (1, B)]),
        Err(Error::AmountOverflow)
    );
}

#[test]
fn rejects_a_regular_transaction_and_ignores_display_tags() {
    let options = [&[A][..], &[B][..]];
    let raw = map_with_name(&options, b"test tag");
    let pools = PoolMap::parse(&raw, 2).unwrap();
    let mut tx = coinbase(&[(100, B)]);
    assert_eq!(
        pools.winner(&StrippedTransaction::parse(&tx).unwrap()),
        Ok(Some(1))
    );
    tx[5] = 1;
    assert_eq!(
        pools.winner(&StrippedTransaction::parse(&tx).unwrap()),
        Err(Error::NotCoinbase)
    );
}

#[test]
fn replays_three_consecutive_mainnet_coinbases_against_one_fixed_map() {
    let first = hex::decode("76a914536ffa992491508dca0354e52f32a3a7a679a53a88ac").unwrap();
    let second = hex::decode("76a914b69ab74bd1628764e396d119a408e7f8070fd00c88ac").unwrap();
    let raw = map(&[&[&first], &[&second]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    for (fixture, txid, expected) in [
        (
            include_str!("fixtures/840000.hex"),
            "a0db149ace545beabbd87a8d6b20ffd6aa3b5a50e58add49a3d435f898c272cf",
            Some(0),
        ),
        (
            include_str!("fixtures/840001.hex"),
            "9c1fb2beeffb56f38917867fc6726aaed2eafac7d5cc51e8eb5d797666587d48",
            Some(1),
        ),
        (
            include_str!("fixtures/840002.hex"),
            "166be49bbb6a1d25d47a0d66a7c02e8bb6ae1b5dc0ada1512c91db13ba4efaf2",
            None,
        ),
    ] {
        let bytes = hex::decode(fixture.trim()).unwrap();
        let tx = StrippedTransaction::parse(&bytes).unwrap();
        let mut displayed = tx.txid();
        displayed.reverse();
        assert_eq!(hex::encode(displayed), txid);
        assert_eq!(pools.winner(&tx), Ok(expected));
    }
}

#[test]
fn r_128_the_next_block_cannot_replace_a_miss_at_the_target() {
    let second = hex::decode("76a914b69ab74bd1628764e396d119a408e7f8070fd00c88ac").unwrap();
    let raw = map(&[&[A], &[&second]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    let first = hex::decode(include_str!("fixtures/840000.hex").trim()).unwrap();
    let hit = hex::decode(include_str!("fixtures/840001.hex").trim()).unwrap();
    assert_eq!(pools.at_height(840_000, 840_000, &first), Ok(None));
    assert_eq!(pools.at_height(840_000, 840_001, &hit), Err(Error::Height));
    assert_eq!(pools.at_height(840_001, 840_001, &hit), Ok(Some(1)));
}

#[test]
fn r_129_a_malformed_coinbase_never_authorizes_a_refund() {
    let raw = map(&[&[A], &[B]]);
    let pools = PoolMap::parse(&raw, 2).unwrap();
    assert_eq!(pools.at_height(10, 10, &[]), Err(Error::InvalidEncoding));
    assert_eq!(
        pools.at_height(10, 9, &coinbase(&[(1, A)])),
        Err(Error::Height)
    );
}
