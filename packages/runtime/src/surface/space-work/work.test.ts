// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fixtureWork } from "../../bridge/studio-work";
import { spaceWork } from "./panel";
const settle = () => new Promise<void>(resolve=>setTimeout(resolve,0));
const button=(el:HTMLElement,key:string)=>{const b=el.querySelector<HTMLButtonElement>(`button[data-work="${key}"]`);if(!b)throw Error(key);b.click();};
describe("space work",()=>{
 it("reads further pages and displays an empty result",async()=>{
 const api=fixtureWork(async()=>{});
 const list=vi.spyOn(api,"list").mockResolvedValueOnce({items:[],pagination:{page:1,limit:20,total:21,has_next_page:true}}).mockResolvedValueOnce({items:[],pagination:{page:2,limit:20,total:21,has_next_page:false}});
 const panel=spaceWork("sp",api,()=>"en");await settle();button(panel.el,"next");await settle();
 expect(list.mock.lastCall?.[1].page).toBe(2);expect(panel.el.textContent).toContain("No work items");panel.off();
 });
 it("discards an outstanding read after the account changes and the section closes",async()=>{
 const api=fixtureWork(async()=>{});let complete=()=>{};
 vi.spyOn(api,"list").mockImplementation(()=>new Promise(resolve=>{complete=()=>resolve({items:[{id:"secret",space_id:"sp",title:"Previous account",display_status:"done",revision:1,open_attention_count:0}],pagination:{page:1,limit:20,total:1,has_next_page:false}})}));
 const panel=spaceWork("sp",api,()=>"en");await settle();panel.off();complete();await settle();expect(panel.el.textContent).not.toContain("Previous account");
 });
 it("reads current state after an interrupted command without replaying it",async()=>{
 const api=fixtureWork(async()=>{});const send=vi.spyOn(api,"command").mockRejectedValue(new Error("Connection lost"));const get=vi.spyOn(api,"get");
 const panel=spaceWork("sp",api,()=>"en");await settle();button(panel.el,"item");await settle();button(panel.el,"pause");await settle();
 expect(send).toHaveBeenCalledTimes(1);expect(get).toHaveBeenCalledTimes(2);expect(panel.el.textContent).toContain("Connection lost");panel.off();
 });
 it("uses the viewer's grants for costs and insights",async()=>{
 const api=fixtureWork(async()=>{});const rights=await api.access("sp",{});vi.spyOn(api,"access").mockResolvedValue({...rights,cost:false,audit:false});
 const cost=vi.spyOn(api,"cost");const panel=spaceWork("sp",api,()=>"en");await settle();button(panel.el,"item");await settle();button(panel.el,"run");await settle();expect(cost).not.toHaveBeenCalled();expect(panel.el.querySelector('[data-work=insights]')).toBeNull();panel.off();
 });
});
