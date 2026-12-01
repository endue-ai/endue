use super::*;

#[test]
fn private_room_work_is_bound_to_the_shell_the_account_and_the_selected_space(){
 let fake=FakePlatform::start();let core=desk("work-room",&fake);
 let req=json!({"scope":{"permission":"studio:manage"},"spaceId":"sp","runId":"run","revision":4,"command":"pause"});
 assert_eq!(call(&core,AGENTS,"studio.work.command",req.clone()).unwrap_err().code,ErrorCode::PermissionDenied);
 assert!(fake.seen().is_empty());
 grant(&core,"desk",json!({"permission":"studio:manage"}));
 let path="/api/v1/work-runs/run";let cmd="/api/v1/work-runs/run/commands";
 let snapshot=|space:&str,revision:u64,status:&str|json!({"data":{"id":"run","space_id":space,"work_item_id":"item","pattern":"single","status":status,"tasks":[],"revision":revision}});
 fake.state().reply_to("GET",path,snapshot("other",4,"running"));
 assert!(call(&core,"desk","studio.work.command",req.clone()).is_err());
 assert!(fake.seen().iter().all(|r|r.path!=cmd));
 fake.state().reply_to("GET",path,snapshot("sp",5,"paused"));
 fake.state().fail_at(cmd,409,"REVISION_CONFLICT","Review the run.");
 assert_eq!(call(&core,"desk","studio.work.command",req.clone()).unwrap_err().code,ErrorCode::AlreadyExists);
 let latest=call(&core,"desk","studio.work.run",json!({"scope":{"permission":"studio:manage"},"spaceId":"sp","runId":"run"})).unwrap();
 assert_eq!(latest["status"],"paused");assert_eq!(latest["revision"],5);
 fake.state().fail_at(path,403,"FORBIDDEN","Room membership changed.");
 assert_eq!(call(&core,"desk","studio.work.command",req).unwrap_err().code,ErrorCode::PermissionDenied);
 assert!(fake.seen().iter().all(|r|r.headers["authorization"]=="Bearer token-1"));
}
