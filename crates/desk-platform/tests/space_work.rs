use desk_platform::{Platform,Tokens, fake::FakePlatform, space_work::*};
use serde_json::{Value,json};
use std::sync::Arc;

struct Member;
impl Tokens for Member {
 fn token(&self)->Option<String>{Some("token-1".into())}
 fn refresh(&self,_:&str)->Option<String>{None}
}
fn setup()->(FakePlatform,Platform){
 let server=FakePlatform::start();
 let api=Platform::new(server.url(),Arc::new(Member)).unwrap();
 (server,api)
}
fn reply(server:&FakePlatform,method:&str,path:&str,v:Value){server.state().reply_to(method,path,json!({"data":v}));}
fn brief()->Value{json!({"id":"run","revision":2,"cancel_requested":false,"pause_requested":false,"status":"running"})}
fn item()->Value{json!({"id":"item","space_id":"sp","room_id":"room","title":"Review","display_status":"in_progress","revision":2,"open_attention_count":1,"latest_run":brief(),"request":{"goal":"Review","acceptance_criteria":[],"deliverables":[]},"results":[],"attention_items":[]})}
fn result()->Value{json!({"id":"result","space_id":"sp","work_item_id":"item","title":"Report","kind":"report","revision":4,"versions":[]})}
fn version()->Value{json!({"id":"v2","result_id":"result","version_no":2,"created_at":"today","artifact_id":"artifact"})}
#[test]
fn list_metadata_and_filters_survive_a_page_without_rows(){
 let (s,api)=setup();
 for path in ["/api/v1/spaces/sp/work-items","/api/v1/spaces/sp/results"]{
  s.state().reply_to("GET",path,json!({"data":[],"meta":{"pagination":{"page":3,"limit":5,"total":10,"has_next_page":false}}}));
 }
 let page=api.work_items("sp",3,5,"active","none").unwrap();
 assert_eq!(page.pagination.total,10);
 assert!(page.items.is_empty());
 let calls=s.seen();
 assert_eq!(calls.last().unwrap().query["rooms"],"none");
 assert_eq!(calls.last().unwrap().query["status"],"active");
 assert_eq!(api.work_results("sp",3,5,Some("room")).unwrap().pagination.page,3);
 let calls=s.seen();let req=calls.last().unwrap();
 assert_eq!(req.query["room_id"],"room");assert_eq!(req.query["page"],"3");
 assert_eq!(req.headers["authorization"],"Bearer token-1");
}

#[test]
fn writes_use_gateway_resource_routes_reviewed_revisions_and_explicit_null(){
 let (s,api)=setup();
 reply(&s,"GET","/api/v1/work-items/item",item());
 reply(&s,"POST","/api/v1/work-items/item/runs",item());
 let start=NewRun{client_request_id:"request-01".into(),reason:"retry".into(),instruction:None,narrowed:None};
 assert_eq!(api.start_work_run("sp","item",&start).unwrap().item.room_id.as_deref(),Some("room"));
 assert_eq!(s.seen().last().unwrap().body,json!({"client_request_id":"request-01","reason":"retry"}));
 reply(&s,"GET","/api/v1/work-runs/run",json!({"id":"run","space_id":"sp","work_item_id":"item","revision":2,"pattern":"single","status":"running","tasks":[]}));
 reply(&s,"POST","/api/v1/work-runs/run/commands",brief());
 api.command_work_run("sp","run","pause",2).unwrap();
 assert_eq!(s.seen().last().unwrap().body,json!({"command":"pause","expected_revision":2}));
 reply(&s,"GET","/api/v1/work-runs/run/cost",json!({"run_id":"run","state":"unavailable","settled_credits":null,"active_attempts":true}));
 assert!(api.work_run_cost("sp","run").unwrap().settled_credits.is_none());
 let attention=json!({"id":"att","space_id":"sp","reason":"missing_input","kind":"input_needed","state":"open","revision":3,"options":[{"key":"answer","requires_input":true}],"detail":{"question":"Which report?"}});
 reply(&s,"GET","/api/v1/spaces/sp/attention-items",json!([attention]));
 reply(&s,"POST","/api/v1/attention-items/att/resolve",attention);
 api.resolve_work_attention("sp","att",&Resolution{expected_revision:3,option_key:"answer".into(),input:Some("Annual".into()),excluded_criteria:None,excluded_deliverables:None}).unwrap();
 assert_eq!(s.seen().last().unwrap().body,json!({"expected_revision":3,"option_key":"answer","input":"Annual"}));
 reply(&s,"GET","/api/v1/work-results/result",result());
 reply(&s,"POST","/api/v1/work-results/result/versions",version());
 api.add_work_version("sp","result","request-02","v1","artifact").unwrap();
 assert_eq!(s.seen().last().unwrap().body,json!({"client_request_id":"request-02","base_version_id":"v1","source":{"type":"artifact","id":"artifact"}}));
 reply(&s,"POST","/api/v1/work-results/result/accept",result());
 for chosen in [Some("v1"),None]{
  api.accept_work_version("sp","result",chosen,4).unwrap();
  assert_eq!(s.seen().last().unwrap().body,json!({"version_id":chosen,"expected_revision":4}));
 }
}
