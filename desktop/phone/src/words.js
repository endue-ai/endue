// The phone page's words in the desk's six languages (ADR 0645). The page speaks the desk's language
// once the desk says it, and the phone's own until then.

export const LANGS = ["ko", "en", "ja", "zh", "fr", "de"];

export const WORDS = {
  ko: {
    connecting: "데스크에 연결하는 중입니다.",
    open: "데스크와 연결되어 있습니다.",
    lost: "데스크와 연결이 끊겼습니다. 다시 연결하는 중입니다.",
    off: "데스크에서 폰 연결을 껐습니다.",
    replaced: "이 페이지가 다른 창에서 열렸습니다.",
    unpaired: "이 폰은 데스크와 페어링되어 있지 않습니다.",
    unpairedHint: "데스크의 설정 › 폰에서 페어링을 누르고, 나오는 QR 코드를 이 폰으로 찍으세요.",
    working: "Eris가 일하는 중입니다.",
    waiting: "기다리는 일 {n}개",
    answerHint: "Eris에게 말로 답하세요. 예: “응, 해”, “아니”, “나중에”.",
    asks: "Eris가 묻는 것 {n}개",
    askYes: "“응”, “이번 대화 동안은 계속”, “아니”, “나중에” 중 하나로 답하세요.",
    askCode:
      "되돌릴 수 없는 일입니다. 허락하려면 이 번호를 입력하세요: {code}. 데스크에서 답하려면 “책상에서”라고 보내세요.",
    prompt: "{who}: {what} 권한을 묻습니다",
    approval: "{who}: {what} 하려고 합니다",
    held: "{who} 루틴: {what} 보류됨",
    placeholder: "예: 오늘 일정 알려줘 (키보드의 마이크로 말해도 됩니다)",
    label: "Eris에게 할 말",
    send: "보내기",
    stop: "멈추기",
    speakOn: "답을 소리 내어 읽기: 켜짐",
    speakOff: "답을 소리 내어 읽기: 꺼짐",
    failed: "보내지 못했습니다. 연결을 확인하고 다시 보내세요.",
  },
  en: {
    connecting: "Connecting to the desk.",
    open: "Connected to the desk.",
    lost: "The connection to the desk was lost. Reconnecting.",
    off: "The desk switched the phone page off.",
    replaced: "This page was opened in another window.",
    unpaired: "This phone is not paired with the desk.",
    unpairedHint:
      "On the desk, open Settings › Phone, press Pair and scan the QR code with this phone.",
    working: "Eris is working.",
    waiting: "{n} waiting",
    answerHint: "Answer Eris in words, such as “yes, go”, “no” or “later”.",
    asks: "Eris asks ({n})",
    askYes: "Answer “yes”, “for this conversation”, “no” or “later”.",
    askCode:
      "This cannot be taken back. To allow it, type {code}. To answer at the desk, send “at the desk”.",
    prompt: "{who} asks for {what}",
    approval: "{who} wants to {what}",
    held: "{who} routine: {what} on hold",
    placeholder: "For example: what's on today? (or speak with the keyboard's microphone)",
    label: "What to tell Eris",
    send: "Send",
    stop: "Stop",
    speakOn: "Read answers aloud: on",
    speakOff: "Read answers aloud: off",
    failed: "It was not sent. Check the connection and send it again.",
  },
  ja: {
    connecting: "デスクに接続しています。",
    open: "デスクに接続しています。",
    lost: "デスクとの接続が切れました。再接続しています。",
    off: "デスクでスマートフォン接続がオフになりました。",
    replaced: "このページは別のウィンドウで開かれました。",
    unpaired: "このスマートフォンはデスクとペアリングされていません。",
    unpairedHint:
      "デスクの設定 › スマートフォンでペアリングを押し、表示された QR コードをこのスマートフォンで読み取ってください。",
    working: "Eris が作業中です。",
    waiting: "待っていること {n} 件",
    answerHint: "Eris に言葉で答えてください。例:「うん、して」「いいえ」「あとで」。",
    asks: "Eris からの質問 {n} 件",
    askYes: "「はい」「この会話の間は」「いいえ」「あとで」のどれかで答えてください。",
    askCode:
      "取り消せない操作です。許可するにはこの番号を入力してください: {code}。デスクで答えるには「デスクで」と送ってください。",
    prompt: "{who}: {what} の許可を求めています",
    approval: "{who}: {what} をしようとしています",
    held: "{who} ルーティン: {what} を保留中",
    placeholder: "例: 今日の予定は?(キーボードのマイクで話しても構いません)",
    label: "Eris に伝えること",
    send: "送信",
    stop: "停止",
    speakOn: "答えを読み上げる: オン",
    speakOff: "答えを読み上げる: オフ",
    failed: "送信できませんでした。接続を確認して、もう一度送ってください。",
  },
  zh: {
    connecting: "正在连接桌面。",
    open: "已连接到桌面。",
    lost: "与桌面的连接已断开,正在重新连接。",
    off: "桌面已关闭手机连接。",
    replaced: "此页面已在另一个窗口中打开。",
    unpaired: "这部手机尚未与桌面配对。",
    unpairedHint: "在桌面上打开 设置 › 手机,点按 配对,然后用这部手机扫描二维码。",
    working: "Eris 正在工作。",
    waiting: "{n} 件事在等待",
    answerHint: "用话语回答 Eris,例如“好,做吧”“不”“稍后”。",
    asks: "Eris 的问题 {n} 个",
    askYes: "请用“好”“这次对话都可以”“不”或“稍后”回答。",
    askCode: "此操作无法撤销。要允许,请输入这个数字:{code}。要在桌前回答,请发送“在桌前”。",
    prompt: "{who}:请求 {what} 权限",
    approval: "{who}:想要 {what}",
    held: "{who} 例程:{what} 已暂停",
    placeholder: "例如:今天有什么安排?(也可以用键盘的麦克风说)",
    label: "要告诉 Eris 的话",
    send: "发送",
    stop: "停止",
    speakOn: "朗读回答:开",
    speakOff: "朗读回答:关",
    failed: "未能发送。请检查连接后重新发送。",
  },
  fr: {
    connecting: "Connexion au bureau.",
    open: "Connecté au bureau.",
    lost: "La connexion au bureau est perdue. Reconnexion.",
    off: "Le bureau a désactivé la page téléphone.",
    replaced: "Cette page a été ouverte dans une autre fenêtre.",
    unpaired: "Ce téléphone n'est pas associé au bureau.",
    unpairedHint:
      "Sur le bureau, ouvrez Réglages › Téléphone, appuyez sur Associer et scannez le code QR avec ce téléphone.",
    working: "Eris travaille.",
    waiting: "{n} en attente",
    answerHint:
      "Répondez à Eris avec des mots, par exemple « oui, vas-y », « non » ou « plus tard ».",
    asks: "Eris demande ({n})",
    askYes: "Répondez « oui », « pour cette conversation », « non » ou « plus tard ».",
    askCode:
      "Cette action est irréversible. Pour l’autoriser, tapez {code}. Pour répondre au bureau, envoyez « au bureau ».",
    prompt: "{who} demande {what}",
    approval: "{who} veut {what}",
    held: "Routine {who} : {what} en attente",
    placeholder: "Par exemple : qu'y a-t-il aujourd'hui ? (ou dictez avec le micro du clavier)",
    label: "À dire à Eris",
    send: "Envoyer",
    stop: "Arrêter",
    speakOn: "Lire les réponses à voix haute : activé",
    speakOff: "Lire les réponses à voix haute : désactivé",
    failed: "Non envoyé. Vérifiez la connexion et renvoyez-le.",
  },
  de: {
    connecting: "Verbindung zum Desk wird hergestellt.",
    open: "Mit dem Desk verbunden.",
    lost: "Die Verbindung zum Desk ist abgebrochen. Neu verbinden.",
    off: "Der Desk hat die Telefonseite ausgeschaltet.",
    replaced: "Diese Seite wurde in einem anderen Fenster geöffnet.",
    unpaired: "Dieses Telefon ist nicht mit dem Desk gekoppelt.",
    unpairedHint:
      "Öffnen Sie am Desk Einstellungen › Telefon, tippen Sie auf Koppeln und scannen Sie den QR-Code mit diesem Telefon.",
    working: "Eris arbeitet.",
    waiting: "{n} warten",
    answerHint: "Antworten Sie Eris in Worten, etwa „ja, mach“, „nein“ oder „später“.",
    asks: "Eris fragt ({n})",
    askYes: "Antworten Sie mit „ja“, „für dieses Gespräch“, „nein“ oder „später“.",
    askCode:
      "Das lässt sich nicht rückgängig machen. Zum Erlauben geben Sie {code} ein. Um am Schreibtisch zu antworten, senden Sie „am Schreibtisch“.",
    prompt: "{who} bittet um {what}",
    approval: "{who} möchte {what}",
    held: "Routine {who}: {what} angehalten",
    placeholder: "Zum Beispiel: Was steht heute an? (oder mit dem Mikrofon der Tastatur sprechen)",
    label: "Was Sie Eris sagen",
    send: "Senden",
    stop: "Stoppen",
    speakOn: "Antworten vorlesen: ein",
    speakOff: "Antworten vorlesen: aus",
    failed: "Nicht gesendet. Prüfen Sie die Verbindung und senden Sie erneut.",
  },
};

/** One of the six for a language tag such as `ko-KR`; English for any other. */
export function languageOf(tag) {
  const code = String(tag ?? "")
    .slice(0, 2)
    .toLowerCase();
  return LANGS.includes(code) ? code : "en";
}

/** `key` in `lang`, with `{name}` filled from `vars`. */
export function wordOf(lang, key, vars = {}) {
  const text = WORDS[languageOf(lang)][key] ?? WORDS.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
}
