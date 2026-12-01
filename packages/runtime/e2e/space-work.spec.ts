import { expect,test } from "@playwright/test";
import { openShell } from "./shell-helpers";
for(const lang of ["ko","en"]){
 test(`native work, attention and result versions in ${lang}`,async({page})=>{
 await openShell(page,`?lang=${lang}&endue=signed-in`);
 await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
 const workspace=page.locator("[data-space-workspace]");
 await workspace.getByRole("button",{name:lang==="ko"?"업무":"Work",exact:true}).click();
 const panel=workspace.locator("[data-space-work]");
 const click=(key:string)=>panel.locator(`button[data-work="${key}"]`).first().click();
 await click("new");await panel.locator("textarea[name=goal]").fill("Prepare the release");await click("create");
 await expect(panel.getByRole("heading",{name:"Prepare the release"})).toBeVisible();
 await click("attention");await panel.locator("input[name=answer]").fill("Approved");await click("resolve");
 await expect(panel.locator("[data-work=resolve]")).toHaveCount(0);
 await click("results");await click("result");await panel.locator("input[name=artifact]").fill("art_release");await click("version");
 await expect(panel.locator("[data-latest]")).toContainText("2");await panel.locator("select[name=version]").selectOption({index:0});await click("accept");
 await expect(panel.locator("[data-accepted]")).toContainText("1");await expect(panel.locator("[data-latest]")).toContainText("2");await click("clear");await expect(panel.locator("[data-accepted]")).not.toContainText("1");
 await expect(panel.locator("iframe")).toHaveCount(0);
 });
}
