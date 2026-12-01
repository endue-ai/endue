use super::*;

#[test]
fn private_room_work_is_bound_to_the_shell_the_account_and_the_selected_space() {
    let fake = FakePlatform::start();
    let core = desk("work-room", &fake);
    let req = json!({"scope":{"permission":"studio:manage"},"spaceId":"sp","runId":"run","revision":4,"command":"pause"});
    assert_eq!(
        call(&core, AGENTS, "studio.work.command", req.clone())
            .unwrap_err()
            .code,
        ErrorCode::PermissionDenied
    );
    assert!(fake.seen().is_empty());
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let path = "/api/v1/work-runs/run";
    let cmd = "/api/v1/work-runs/run/commands";
    let snapshot = |space: &str, revision: u64, status: &str| json!({"data":{"id":"run","space_id":space,"work_item_id":"item","pattern":"single","status":status,"tasks":[],"revision":revision}});
    fake.state()
        .reply_to("GET", path, snapshot("other", 4, "running"));
    assert!(call(&core, "desk", "studio.work.command", req.clone()).is_err());
    assert!(fake.seen().iter().all(|r| r.path != cmd));
    fake.state()
        .reply_to("GET", path, snapshot("sp", 5, "paused"));
    fake.state()
        .fail_at(cmd, 409, "REVISION_CONFLICT", "Review the run.");
    assert_eq!(
        call(&core, "desk", "studio.work.command", req.clone())
            .unwrap_err()
            .code,
        ErrorCode::AlreadyExists
    );
    let latest = call(
        &core,
        "desk",
        "studio.work.run",
        json!({"scope":{"permission":"studio:manage"},"spaceId":"sp","runId":"run"}),
    )
    .unwrap();
    assert_eq!(latest["status"], "paused");
    assert_eq!(latest["revision"], 5);
    fake.state()
        .fail_at(path, 403, "FORBIDDEN", "Room membership changed.");
    assert_eq!(
        call(&core, "desk", "studio.work.command", req)
            .unwrap_err()
            .code,
        ErrorCode::Forbidden
    );
    assert!(
        fake.seen()
            .iter()
            .all(|r| r.headers["authorization"] == "Bearer token-1")
    );
}

#[test]
fn clearing_an_accepted_version_is_an_explicit_signed_in_write() {
    let fake = FakePlatform::start();
    let core = desk("work-result-clear", &fake);
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let params = json!({"scope":{"permission":"studio:manage"},"spaceId":"sp","resultId":"result","revision":7});
    let version = json!({"id":"v2","result_id":"result","version_no":2,"artifact_id":"art","created_at":"today"});
    let current = json!({"id":"result","space_id":"sp","work_item_id":"wi","kind":"report","title":"Report","revision":7,"latest_version":version,"accepted_version_id":"v1","versions":[version]});
    fake.state().reply_to(
        "GET",
        "/api/v1/work-results/result",
        json!({"data":current}),
    );
    let mut cleared = current;
    cleared
        .as_object_mut()
        .unwrap()
        .remove("accepted_version_id");
    cleared["revision"] = 8.into();
    fake.state().reply_to(
        "POST",
        "/api/v1/work-results/result/accept",
        json!({"data":cleared}),
    );
    let answer = call(&core, "desk", "studio.work.clear", params.clone()).unwrap();
    assert_eq!(answer["latest_version"]["id"], "v2");
    assert!(answer.get("accepted_version_id").is_none());
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"version_id":null,"expected_revision":7})
    );
    let signed_out =
        Core::new(roots(&home("work-signed-out"))).with_platform(platform(&fake, None));
    grant(&signed_out, "desk", json!({"permission":"studio:manage"}));
    let count = fake.seen().len();
    assert!(call(&signed_out, "desk", "studio.work.clear", params).is_err());
    assert_eq!(fake.seen().len(), count);
}
