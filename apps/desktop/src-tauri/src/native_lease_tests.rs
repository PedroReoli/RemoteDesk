use super::*;
#[test]
fn action_boundary_rejects_revocation_during_preflight_and_stops_compound_input() {
    use std::cell::Cell;
    let lease = prepared("CONTROL");
    lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .unwrap();
    let calls = Cell::new(0);
    assert!(lease
        .with_io(true, |p| p.step(
            || {
                lease.stop();
                Ok(())
            },
            || {
                calls.set(calls.get() + 1);
                Ok(())
            }
        ))
        .is_err());
    assert_eq!(
        calls.get(),
        0,
        "revoke after target lookup must prevent injection"
    );
    let lease = prepared("CONTROL");
    lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .unwrap();
    assert!(lease
        .with_io(true, |p| {
            for _ in 0..20 {
                p.step(
                    || Ok(()),
                    || {
                        calls.set(calls.get() + 1);
                        lease.stop();
                        Ok(())
                    },
                )?;
            }
            Ok(())
        })
        .is_err());
    assert_eq!(
        calls.get(),
        1,
        "only the already-entered syscall may complete"
    );
}
#[test]
fn expired_liveness_cannot_be_revived_by_late_pong_or_guard() {
    for pong_first in [false, true] {
        let lease = prepared("CONTROL");
        lease
            .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
            .unwrap();
        {
            let mut state = lease.state.lock().unwrap();
            state.pong = Some(Instant::now() - FRESHNESS);
        }
        if pong_first {
            lease.fresh_pong();
            lease.refresh_guard(true);
        } else {
            lease.refresh_guard(true);
            lease.fresh_pong();
        }
        assert!(lease.stopped());
        assert!(lease.check(true).is_err());
    }
}
fn binding(scope: &str) -> Binding {
    Binding {
        origin: "https://fixture.invalid".into(),
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        scope: scope.into(),
        generation: 1,
        peer_fingerprint: "a".repeat(64),
    }
}
fn monitor() -> MonitorStamp {
    MonitorStamp {
        id: 9,
        name: "synthetic-display".into(),
        x: 0,
        y: 0,
        width: 2,
        height: 2,
    }
}
fn prepared(scope: &str) -> Lease {
    let lease = Lease::new(binding(scope), Instant::now() + Duration::from_secs(30));
    lease.refresh_guard(true);
    lease.confirmed();
    lease.fresh_pong();
    lease
}
#[test]
fn native_lease_requires_live_cipher_current_identity_and_bound_human_monitor() {
    let lease = Lease::new(binding("CONTROL"), Instant::now() + Duration::from_secs(30));
    assert!(lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .is_err());
    lease.confirmed();
    lease.refresh_guard(true);
    assert!(lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .is_err());
    lease.fresh_pong();
    let mut wrong = binding("CONTROL");
    wrong.generation = 2;
    assert!(lease
        .authorize(HumanGrant::from_dialog(wrong, monitor()))
        .is_err());
    lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .unwrap();
    assert_eq!(lease.monitor().unwrap(), monitor());
    assert!(lease.check(true).is_ok());
    assert!(lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .is_err());
}
#[test]
fn native_lease_view_never_allows_input_and_expired_lease_never_restores() {
    let lease = prepared("VIEW");
    lease
        .authorize(HumanGrant::from_dialog(binding("VIEW"), monitor()))
        .unwrap();
    assert!(lease.check(false).is_ok());
    assert!(lease.check(true).is_err());
    lease.stop();
    lease.refresh_guard(true);
    lease.fresh_pong();
    lease.confirmed();
    assert!(lease.check(false).is_err());
}
#[test]
fn native_lease_loses_io_when_fresh_pong_or_guard_is_missing() {
    let lease = prepared("CONTROL");
    lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .unwrap();
    std::thread::sleep(FRESHNESS + Duration::from_millis(20));
    assert!(lease.with_io(false, |_| Ok(())).is_err());
    lease.refresh_guard(false);
    lease.fresh_pong();
    assert!(lease.stopped());
    assert!(lease.check(false).is_err());
}
#[test]
fn native_lease_revocation_cancels_without_waiting_for_driver_and_discards_inflight_result() {
    use std::sync::{mpsc, Arc};
    let lease = Arc::new(prepared("CONTROL"));
    lease
        .authorize(HumanGrant::from_dialog(binding("CONTROL"), monitor()))
        .unwrap();
    let (entered, when_entered) = mpsc::channel();
    let (release, when_release) = mpsc::channel();
    let io_lease = lease.clone();
    let worker = std::thread::spawn(move || {
        io_lease.with_io(false, |p| {
            p.check()?;
            entered.send(()).unwrap();
            when_release.recv().unwrap();
            Ok(vec![1, 2, 3])
        })
    });
    when_entered.recv().unwrap();
    let stop_lease = lease.clone();
    let (done, when_done) = mpsc::channel();
    let stop = std::thread::spawn(move || {
        stop_lease.stop();
        done.send(()).unwrap()
    });
    let until = Instant::now() + Duration::from_secs(1);
    while !lease.stopped() {
        assert!(Instant::now() < until);
        std::thread::yield_now()
    }
    assert!(when_done.recv_timeout(Duration::from_millis(200)).is_ok());
    assert!(lease.with_io(true, |_| Ok(())).is_err());
    release.send(()).unwrap();
    assert!(worker.join().unwrap().is_err());
    stop.join().unwrap();
    assert!(lease.with_io(true, |_| Ok(())).is_err());
}
