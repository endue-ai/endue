// Whether what the steps did stands as it is (ADR 0991), told by what their window says while they go on
// in it: the window they left asks for nothing, is busy with nothing, and none of them brought a message
// that something did not go through. The desk then says the closing words she gave with the steps, with no
// look of hers in between. So whatever is in doubt does not count: she goes on from what the steps
// answered, as without such words.
import { thingsIn } from "./called.js";
import { nameOf } from "./outline.js";

/** What waits for an answer before anything else goes on; what opened for more to be chosen in it, or shows
 *  that something goes on. */
const ASKS = /(?:^|AX)sheet$|dialog$|alert$/i;
const OPENS = /popover$|^(?:AX)?menu$|(?:busy|progress)indicator$/i;
const asks = (/** @type {any} */ e) => ASKS.test(e.role) || ASKS.test(e.subrole ?? "");
const openIn = (/** @type {any[]} */ nodes) => nodes.filter((e) => OPENS.test(e.role)).length;

/** Of more new lines than this at once none is a message: it is another page, there to be read. */
const PAGE = 12;
/** A question, whatever the language. */
const QUESTION = /[?？]["”'’)」]?\s*$/;

const listed = (/** @type {string} */ words) => words.trim().split(/\s*[,\n]\s*/);

/** Words that say something did not go through, is still wanted or is still going on. In English, French
 *  and German a word stands apart: these begin one, and those are whole. */
const BEGINS = listed(`
  error, invalid, incorrect, wrong, fail, denied, refus, reject, expired, require, missing, unable
  unavailable, unsaved, unsupported, warning, problem, sorry, oops, please
  loading, sending, saving, uploading, downloading, processing, connecting
  erreur, échec, échoué, impossible, introuvable, obligatoire, requis, expiré, réessaye, avertissement
  problème, désolé, veuillez, chargement, patientez
  fehler, fehlgeschlagen, ungültig, falsch, abgelehnt, verweigert, erforderlich, pflichtfeld, abgelaufen
  nicht, kein, erneut, warnung, leider, bitte
`);
const WHOLE = listed(`
  not, cannot, can t, couldn t, didn t, doesn t, don t, isn t, won t, no longer, no results, try again
  too many, too long, too short, too large, in progress
  pas, en cours, lädt, wird geladen, wird gesendet, wird gespeichert
`);
/** Those of Korean, Japanese and Chinese, wherever they stand. */
const HOLDS = listed(`
  오류, 에러, 실패, 잘못, 올바르, 올바른, 유효하지, 유효한, 되지 않, 하지 않, 않았, 않습, 않아, 않는, 못했
  안 됩니다, 안 돼, 수 없, 없습니다, 없어요, 필수, 필요, 주세요, 입력하세, 선택하세, 확인하세, 로그인하세
  로그인 후, 시도하세, 만료, 거부, 경고, 문제가, 죄송, 권한, 로드 중, 로딩, 하는 중, 오는 중, 내는 중
  저장 중, 처리 중, 전송 중, 연결 중, 잠시만
  エラー, 失敗, 正しく, 無効, 間違, ません, なかった, 必須, 必要, ください, もう一度, 期限切れ, 拒否, 警告
  問題が, 込み中, 送信中, 保存中, 処理中, ロード中, 接続中, お待ち
  错误, 錯誤, 失败, 无效, 無效, 不正确, 不正確, 不到, 无法, 無法, 不能, 必填, 请, 請, 重试, 重試, 过期, 過期
  拒绝, 拒絕, 出现问题, 出了问题, 發生問題, 抱歉, 未保存, 没有, 沒有, 正在, 加载, 載入中, 处理中, 處理中
`);

/** Whether `text` tells of trouble or of something still going on, or asks something. */
export function troubled(/** @type {string} */ text) {
  const plain = text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  const words = ` ${plain.trim()} `;
  const says = (/** @type {string[]} */ list, before = "", after = "") =>
    list.some((word) => words.includes(`${before}${word}${after}`));
  return QUESTION.test(text) || says(BEGINS, " ") || says(WHOLE, " ", " ") || says(HOLDS);
}

/** What a window says of itself: its name, and the words on it that name no control and no line of a list. */
function saying(/** @type {any[]} */ nodes) {
  const window = nodes.find((e) => /window$/i.test(e.role));
  const words = thingsIn(nodes).filter(({ control, row }) => !control && !row);
  return { name: (window && nameOf(window)) ?? "", words: words.map(({ label }) => label) };
}

/** Watches one window after another while the steps go on in them. */
export function watching() {
  /** What the window said when it was read last. @type {Set<string>} */
  let said = new Set();
  /** How much was open in it before the first act, and whether an act brought trouble. */
  let [open, trouble] = [0, false];
  return {
    /** The window as it was just read: `acted` once a step did something. */
    saw(/** @type {any[]} */ nodes, /** @type {boolean} */ acted) {
      const { name, words } = saying(nodes);
      const now = new Set([name, ...words]);
      const came = [...now].filter((text) => !said.has(text));
      said = now;
      if (!acted) open = openIn(nodes);
      else
        trouble ||= came.some((text) => (came.length <= PAGE || text === name) && troubled(text));
    },

    /** Whether what was done stands, `nodes` being the window it left. */
    settled: (/** @type {any[]} */ nodes) =>
      nodes.length > 0 && !trouble && !nodes.some(asks) && openIn(nodes) <= open,
  };
}
