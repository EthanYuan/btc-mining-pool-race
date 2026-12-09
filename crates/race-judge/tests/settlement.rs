use race_judge::settlement::{settle, Bet, Outcome};
fn bet(choice: u8, stake: u64) -> Bet {
    Bet { choice, stake }
}
#[test]
fn r_131_three_destinations_of_the_same_pot() {
    let list = [
        bet(0, 300),
        bet(0, 600),
        bet(1, 600),
        bet(1, 600),
        bet(2, 900),
    ];
    let win = settle(3000, &list, Some(0), 200).unwrap();
    assert_eq!(win.outcome, Outcome::Paid);
    assert_eq!(
        (win.payouts, win.carry, win.fee),
        (vec![(0, 1960), (1, 3920)], 0, 120)
    );
    let roll = settle(3000, &list, Some(3), 200).unwrap();
    assert_eq!(roll.outcome, Outcome::Carried);
    assert_eq!((roll.payouts, roll.carry, roll.fee), (vec![], 6000, 0));
    let void = settle(3000, &list, None, 200).unwrap();
    assert_eq!(void.outcome, Outcome::Refunded);
    assert_eq!(
        (void.payouts, void.carry, void.fee),
        (
            vec![(0, 300), (1, 600), (2, 600), (3, 600), (4, 900)],
            3000,
            0
        )
    );
}
#[test]
fn r_03_r_78_full_pot_fee_and_remainder_follow_the_winning_entries() {
    let list = [bet(0, 300), bet(0, 600), bet(1, 900)];
    let paid = settle(900, &list, Some(0), 200).unwrap();
    assert_eq!((paid.payouts, paid.fee), (vec![(0, 882), (1, 1764)], 54));
    let tie = settle(1, &[bet(1, 10), bet(0, 10), bet(1, 10)], Some(1), 0).unwrap();
    assert_eq!(tie.payouts, vec![(0, 16), (2, 15)]);
    let three = settle(2, &[bet(0, 300); 3], Some(0), 0).unwrap();
    assert_eq!(three.payouts, vec![(0, 301), (1, 301), (2, 300)]);
}
#[test]
fn r_132_many_full_periods_preserve_the_amount_without_prior_entries() {
    let roster = vec![bet(1, 300); 2000];
    let mut carry = 0;
    for n in 1..=100 {
        let next = settle(carry, &roster, Some(0), 200).unwrap();
        assert_eq!(next.carry, n * 600_000);
        assert!(next.payouts.is_empty());
        carry = next.carry;
    }
    assert_eq!(settle(carry, &roster, None, 200).unwrap().carry, carry);
    assert!(settle(u64::MAX, &roster, Some(1), 200).is_none());
    assert!(settle(0, &[bet(0, u64::MAX), bet(1, 1)], None, 0).is_none());
    assert!(settle(0, &roster, Some(1), 1001).is_none());
    assert!(settle(0, &[], None, 0).is_none());
    assert!(settle(0, &[bet(1, 0)], None, 0).is_none());
    assert!(settle(0, &vec![bet(1, 300); 2001], None, 0).is_none());
}
