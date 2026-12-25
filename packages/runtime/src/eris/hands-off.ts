/**
 * "Don't take my mouse" (ADR 1015), typed or said: a whole line that only tells her to keep off the
 * person's mouse, pointer or keyboard, or to give it back, in the desk's six languages. What she does
 * on the computer stops there at once (`task-control.ts`); her other work and the agents she gave
 * work to go on, since none of them has the person's hands. To a question of hers that borrows the
 * hands it is a no (`ask-approvals.ts`). A line that asks for something too ("마우스 쓰지 말고 저장해
 * 줘") is a line for her, and so is one said while she does nothing on the computer.
 */
import { COMPUTER } from "./os-apps";
import { type ErisTask, isOpen } from "./tasks";

const KO_CALL = "(?:아니|아|야|제발|에리스야|에리스)*";
const KO_THING = "(?:내|제|나의|저의)?(?:마우스|커서|포인터|화살표|키보드|화면|컴퓨터)";
const KO_HOW = "를|을|는|은|도|에|좀|자꾸|계속|그만|더|이제|다시|함부로|마음대로|멋대로|허락없이";
const KO_TAKE =
  "(?:가져가|가져|가져다쓰|갖고가|가지고가|뺏어가|뺏어|뺏|빼앗아가|빼앗아|빼앗|쓰|사용하|움직이|옮기|건드리|만지|손대|잡아가|잡|끌고가|차지하)";
const KO_NOT =
  "지(?:좀)?(?:마|마요|마라|마세요|마십시오|말고|말고요|말아|말아요|말아라|말아줘|말아줘요|말아주세요|말라고|말라고요|말라니까|말라니까요|말랬지)";
const KO_BACK =
  "(?:돌려줘|돌려줘요|돌려주세요|돌려놔|내놔|놔|놔줘|놔둬|놔주세요|놓아줘|놓아주세요|내버려둬|손떼|손떼줘|손떼세요)";
const EN_THING = "(?:my|the)(?:mouse|cursor|pointer|keyboard)";
const FR_THING = "(?:ma|la|mon|le)(?:souris|curseur|pointeur|clavier)";
const DE_THING = "(?:meine|die|meinen|den)(?:maus|mauszeiger|zeiger|cursor|tastatur)";
const FR_PLEASE = "(?:silteplaît|silvousplaît)?";

/** Matched on a line in lower case with its spaces and punctuation left out. */
const LINES = [
  `${KO_CALL}${KO_THING}(?:${KO_HOW})*${KO_TAKE}${KO_NOT}`,
  `${KO_CALL}${KO_THING}(?:에서|${KO_HOW})*${KO_BACK}`,
  `(?:please|eris|hey|no)*(?:dont|donot|stop)(?:keep)?(?:tak|grabb?|steal|mov|us|touch|controll?|hijack)(?:e|ing)?${EN_THING}(?:away|fromme|again|please)*`,
  `(?:please|eris|hey|no)*(?:leave${EN_THING}alone|letgoof${EN_THING}|getoff${EN_THING}|(?:keepyour)?handsoff${EN_THING}|givemebackmy(?:mouse|cursor|pointer|keyboard)|give(?:me)?my(?:mouse|cursor|pointer|keyboard)back)(?:please)?`,
  "(?:私の|僕の|俺の)?(?:マウス|カーソル|ポインター?|キーボード)(?:を|に|は)?(?:勝手に|もう)*(?:取ら|とら|奪わ|使わ|動かさ|触ら|さわら|いじら)ないで(?:ください|くれ)?(?:よ|ね)?",
  "(?:私の|僕の|俺の)?(?:マウス|カーソル|ポインター?|キーボード)を?(?:返して|離して|はなして)(?:ください|くれ)?(?:よ|ね)?",
  "请?你?(?:别|不要|不许)(?:再|老|总)?(?:拿走|抢走|移动|控制|占用|动|抢|用|碰|拿)我?的?(?:鼠标|光标|指针|键盘)(?:了|啊|吧)?",
  "请?把?我?的?(?:鼠标|光标|指针|键盘)(?:还给我|还我|放开)(?:了|啊|吧)?",
  `(?:non)?(?:ne)?(?:prends|prenez|touche|touchez|bouge|bougez|utilise|utilisez|vole|volez)(?:pas|plus)à?${FR_THING}${FR_PLEASE}`,
  `(?:non)?(?:arrête|arrêtez)de(?:prendre|toucher|bouger|utiliser|voler)à?${FR_THING}${FR_PLEASE}`,
  `(?:non)?(?:laisse|laissez|lâche|lâchez|rendsmoi|rendezmoi)${FR_THING}(?:tranquille)?${FR_PLEASE}`,
  `(?:bitte)?(?=.*nicht)(?:nimm|nehmen|benutze?|benutzen|bewege?|bewegen|klaue?)(?:sie)?(?:mir)?(?:bitte)?(?:nicht)?${DE_THING}(?:nicht)?(?:weg)?(?:bitte)?`,
  `(?:bitte)?(?:lass|lassen)(?:sie)?(?:bitte)?${DE_THING}(?:inruhe|los)(?:bitte)?`,
  "(?:bitte)?(?:finger|hände)wegvon(?:meiner|der)(?:maus|tastatur)(?:bitte)?",
  "(?:bitte)?gibmir(?:bitte)?(?:meine|die)(?:maus|tastatur)(?:zurück|wieder)(?:bitte)?",
].map((line) => new RegExp(`^${line}$`, "u"));

const plain = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** Whether `text` only tells her to keep off the person's hands. */
export function handsOff(text: string): boolean {
  const line = plain(text);
  return LINES.some((said) => said.test(line));
}

/** The row of a call on the computer that names no app of it (`turn-model.ts`). */
const COMPUTER_ROW = `app:${COMPUTER.slice(0, -1)}`;

/** Her open tasks that work on the computer: a call of theirs went to it. */
export function onComputer(tasks: readonly ErisTask[]): ErisTask[] {
  const there = (task: ErisTask) =>
    task.command?.startsWith(COMPUTER) ||
    task.steps?.some((row) => row.os !== undefined || row.key === COMPUTER_ROW);
  return tasks.filter((task) => isOpen(task) && there(task));
}
