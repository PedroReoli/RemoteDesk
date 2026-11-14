use super::*;

#[tokio::test]
async fn abrupt_relay_loss_ends_connection_and_drops_the_outgoing_queue() {
    let mut fixture = Fixture::with_mode("agent", "quiet").await;
    let (_stop, stopped) = watch::channel(false);
    let (sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        fixture.config("agent"),
        fixture.trusted(),
        stopped,
        outgoing,
        || async { true },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    // Kill only this test's relay subprocess, simulating an abrupt socket loss.
    fixture.child.kill().unwrap();
    fixture.child.wait().unwrap();
    assert!(tokio::time::timeout(Duration::from_secs(4), worker)
        .await
        .unwrap()
        .unwrap()
        .is_err());
    assert!(sender
        .send(Signal {
            kind: "answer".into(),
            payload: "must-not-send".into()
        })
        .await
        .is_err());
}

#[tokio::test]
async fn credential_expiration_closes_real_tls_and_oversized_frames_are_rejected() {
    let fixture = Fixture::with_mode("agent", "quiet").await;
    let mut config = fixture.config("agent");
    config.expires = Instant::now() + Duration::from_secs(5);
    let (_stop, stopped) = watch::channel(false);
    let (_sender, outgoing) = mpsc::channel(8);
    let result = tokio::time::timeout(
        Duration::from_secs(10),
        run(
            config,
            fixture.trusted(),
            stopped,
            outgoing,
            || async { true },
            |_| {},
        ),
    )
    .await
    .unwrap();
    let error = result.unwrap_err();
    assert!(error.contains("expirou"), "Unexpected close: {error}");
    wait_file(&fixture.root.path().join("peer-closed")).await;
    let (mut write, read) = tokio::io::duplex(64 * 1024);
    write
        .write_all(("x".repeat(40 * 1024 + 1) + "\n").as_bytes())
        .await
        .unwrap();
    let mut lines = FramedRead::new(read, LinesCodec::new_with_max_length(40 * 1024));
    assert!(lines.next().await.unwrap().is_err());
}
