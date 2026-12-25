/**
 * Where things are in Settings: its sections, the tabs of the three that have them, where an id that
 * once named a section of its own opens now, and the words each place is found by. Thirteen sections
 * became seven and the account (ADR 0945): Brain is a tab of Eris, Hand gestures one of Input, the
 * Market one of Apps; Notifications are in General, Accessibility in Appearance, the Phone in
 * Connections. The ids of the old sections still open their place, so no link or command breaks.
 */
import { LANGUAGES } from "@endue-ai/bridge";
import { WORK_RULES } from "../work/settings";
import { type SettingsCopy, settingsText } from "./copy";

export const SECTIONS = [
  "account",
  "general",
  // Eris (ADR 0603 named it `voice`; `eris` would match her figure's `.eris` styles).
  "voice",
  "appearance",
  // Input: the keyboard and hand gestures.
  "keyboard",
  "apps",
  "connections",
  "advanced",
] as const;
export type SettingsSection = (typeof SECTIONS)[number];

/** A section's tabs, the first shown unless one is asked for. */
export const TABS = {
  voice: ["talk", "brain", "work", "privacy"],
  keyboard: ["keys", "hands"],
  apps: ["installed", "market"],
} as const satisfies Partial<Record<SettingsSection, readonly string[]>>;
type Tabbed = keyof typeof TABS;
export type SettingsTab = (typeof TABS)[Tabbed][number];

export interface SettingsPlace {
  section: SettingsSection;
  tab?: SettingsTab;
}

/** The ids of sections that are a tab or a part of another section now. */
const MOVED: Record<string, SettingsPlace> = {
  brain: { section: "voice", tab: "brain" },
  hands: { section: "keyboard", tab: "hands" },
  market: { section: "apps", tab: "market" },
  notifications: { section: "general" },
  accessibility: { section: "appearance" },
  phone: { section: "connections" },
  messenger: { section: "connections" },
  friends: { section: "connections" },
};

/** Rows that left the section their openers name: General's approvals and folder rules are on
 * Eris's Work tab now. A row asked for in its old section opens where it is. */
const ROWS_MOVED: Record<string, SettingsPlace> = {
  "desk.eris.approvals": { section: "voice", tab: "work" },
  "desk.eris.send-pause": { section: "voice", tab: "work" },
  [WORK_RULES]: { section: "voice", tab: "work" },
};

export const tabsOf = (section: SettingsSection): readonly SettingsTab[] =>
  (TABS as Partial<Record<SettingsSection, readonly SettingsTab[]>>)[section] ?? [];

/** The place an id opens (a section's, or one a section had before it moved), at `tab` when it has it. */
export function placeOf(id: unknown, tab?: unknown): SettingsPlace | undefined {
  if (typeof id !== "string") return undefined;
  // Own entries only: `constructor` or `toString` is no section.
  const place = (SECTIONS as readonly string[]).includes(id)
    ? { section: id as SettingsSection }
    : Object.hasOwn(MOVED, id)
      ? MOVED[id]
      : undefined;
  if (!place) return undefined;
  const asked = tabsOf(place.section).find((t) => t === tab);
  return asked ? { section: place.section, tab: asked } : place;
}

/** Where `row` is when it left the section `id` names; undefined when it is still there. */
export function rowPlace(id: unknown, row: unknown): SettingsPlace | undefined {
  if (typeof row !== "string" || !Object.hasOwn(ROWS_MOVED, row)) return undefined;
  const moved = ROWS_MOVED[row];
  return moved && placeOf(id)?.section !== moved.section ? moved : undefined;
}

/** A section's name, as the sidebar and the window's title say it. */
export const SECTION_NAME: Record<SettingsSection, SettingsCopy> = {
  account: "account",
  general: "general",
  voice: "eris",
  appearance: "appearance",
  keyboard: "input",
  apps: "apps",
  connections: "connections",
  advanced: "advanced",
};
export const description = (section: SettingsSection): SettingsCopy =>
  `${SECTION_NAME[section]}Description` as SettingsCopy;
export const TAB_NAME: Record<SettingsTab, SettingsCopy> = {
  talk: "tab.talk",
  brain: "brain",
  work: "tab.work",
  privacy: "tab.privacy",
  keys: "keyboard",
  hands: "hands",
  installed: "tab.installed",
  market: "market",
};

/** A section, or a tab of one: what the search looks in. */
type Place =
  | Exclude<SettingsSection, Tabbed>
  | { [S in Tabbed]: `${S}/${(typeof TABS)[S][number]}` }[Tabbed];

const TERMS: Record<Place, string> = {
  account:
    "account endue id profile name avatar picture email user language region time zone timezone notifications inbox sign in sign out login logout 계정 프로필 이름 아바타 사진 이메일 사용자 언어 지역 시간대 알림 받은편지함 인박스 로그인 로그아웃 회원가입",
  general:
    "general desk preferences about version update updates release commit channel language notifications focus do not disturb system background 일반 설정 정보 버전 업데이트 커밋 채널 언어 알림 방해금지 집중 시스템",
  "voice/talk":
    "eris voice listen listening hey wake word name follow-up sounds earcons speech hearing microphone hud overlay island position manner address talk answers volume speaking first feed briefing morning evening weather promises timers reminders words vocabulary phrases 에리스 음성 듣기 이름 효과음 소리 계속 듣기 마이크 섬 위치 말투 호칭 말하기 먼저 브리핑 아침 저녁 날씨 약속 타이머 단어 문구",
  "voice/brain":
    "brain model llm eris local ollama lm studio llama.cpp vllm openrouter openai gemini groq key byok api connection fallback 두뇌 모델 로컬 키 연결 대신 되돌리기",
  "voice/work":
    "eris work approvals ask confirm folder rules commands steps limits tokens progress check done display threads strength calm chips islands tidy windows 에리스 작업 다시 묻지 않기 확인 승인 묻기 폴더 규칙 명령 단계 한도 토큰 진행 표시 실 세기 차분하게 값 조각 섬 정리 창",
  "voice/privacy":
    "eris privacy sees context screen seen keep keeps kept memory forget erase permissions needs voice check 에리스 개인정보 보는 것 화면 기록 보관 기억 지우기 권한 목소리 확인",
  appearance:
    "appearance theme light dark system dark mode wallpaper live pond aurora app icons color colour edges buttons names labels accessibility contrast motion animation 화면 모드 테마 라이트 다크 자동 배경화면 라이브 연못 오로라 앱 아이콘 색 가장자리 버튼 이름 이름표 손쉬운 사용 대비 동작 애니메이션",
  "keyboard/keys": "input keyboard keys shortcuts bindings 입력 키보드 단축키 키바인딩",
  "keyboard/hands":
    "input hands hand gestures gesture camera motion pinch palm swipe 입력 손 제스처 동작 모션 카메라 집기 손바닥",
  "apps/installed": "apps app options 앱 옵션",
  "apps/market": "market install views packs apps themes store 마켓 설치 뷰 팩 앱 테마",
  connections:
    "connections connectors accounts token github sources sync mcp server phone mobile iphone android qr code pair pairing wi-fi wifi local network remote messenger telegram bot chat friends friend appointment handle 연결 커넥터 계정 토큰 동기화 소스 서버 폰 휴대폰 핸드폰 스마트폰 모바일 페어링 와이파이 로컬 네트워크 원격 메신저 텔레그램 봇 채팅 친구 약속",
  advanced:
    "advanced developer init.yaml settings file response time latency metrics measures counts end of speech model memories meaning search model agents watch answer window baton subtitles live windows 고급 개발자 설정 파일 응답 시간 지표 측정 말 끝 모델 기억 뜻 찾기 모델 에이전트 감시 자막 바통",
};
const COPY: Record<Place, readonly SettingsCopy[]> = {
  account: ["account", "accountDescription"],
  general: [
    "general",
    "generalDescription",
    "version.group",
    "version.none",
    "language",
    "languageHint",
    "behavior",
    "dnd",
    "dndHint",
    "historyHint",
  ],
  "voice/talk": [
    "tab.talk",
    "erisHearing",
    "erisSpeaking",
    "erisFirst",
    "erisWordsPhrases",
    "erisListen",
    "erisName",
    "erisFollowUp",
    "erisEarcons",
    "erisHud",
    "erisIsland",
    "erisManner",
    "erisAddress",
    "erisTalk",
    "erisAnswers",
    "erisWordsGroup",
    "erisWords",
  ],
  "voice/brain": ["brain", "brainDescription"],
  "voice/work": [
    "tab.work",
    "erisApprovals",
    "erisApprovalsLevel",
    "erisApprovalsHint",
    "erisApprovalsImportant",
    "erisApprovalsEvery",
    "erisApprovalsNever",
    "erisSendPause",
    "erisSendPauseHint",
  ],
  "voice/privacy": ["tab.privacy", "erisSees", "erisContext", "erisContextSkip"],
  appearance: [
    "appearance",
    "appearanceDescription",
    "light",
    "dark",
    "system",
    "systemHint",
    "wallpaper",
    "wallpaperHint",
    "wallpaperTheme",
    "wallpaperGrid",
    "wallpaperPond",
    "wallpaperAurora",
    "appIcons",
    "appColors",
    "appColorsHint",
    "edgesGroup",
    "edges",
    "edgesHint",
    "edgesOne",
    "edgesAll",
    "edgesEris",
    "names",
    "namesHint",
    "namesWeek",
    "namesAlways",
    "namesOff",
    "accessibility",
    "contrast",
    "contrastHint",
    "normal",
    "high",
    "followSystem",
    "motion",
    "motionHint",
    "reduce",
    "full",
  ],
  "keyboard/keys": [
    "keyboard",
    "shortcuts",
    "shortcutHint",
    "findCommand",
    "change",
    "reset",
    "resetAll",
    "restoreConfirm",
    "restore",
    "remove",
    "none",
    "record",
    "invalid",
    "conflict",
    "replace",
    "cancel",
    "moved",
    "noResults",
    "trySearch",
  ],
  "keyboard/hands": ["hands"],
  "apps/installed": [
    "appsManage",
    "appsEmpty",
    "tab.installed",
    "installed.title",
    "installed.origin.official",
    "installed.origin.market",
    "installed.origin.made",
  ],
  "apps/market": ["market"],
  connections: [
    "connections",
    "connectionsDescription",
    "phone.title",
    "phone.pair",
    "messenger.title",
    "friends.title",
  ],
  advanced: ["advanced", "advancedDescription", "initFile", "initHint", "openInit", "deskSettings"],
};
/** The words of a tabbed section as a whole, its name and what it holds: they lead to it, but no
 * tab of it is picked for them over a tab whose own words hold the query. */
const SHARED: Record<Tabbed, readonly SettingsCopy[]> = {
  voice: ["eris", "erisDescription"],
  keyboard: ["input", "inputDescription"],
  apps: ["apps", "appsDescription"],
};
const PLACES = Object.keys(TERMS) as Place[];
const inEveryLanguage = (keys: readonly SettingsCopy[]) =>
  keys.flatMap((key) => LANGUAGES.map((lang) => settingsText(lang, key)));
const SEARCH_TEXT = Object.fromEntries(
  PLACES.map((place) => [
    place,
    [TERMS[place], ...inEveryLanguage(COPY[place])].join(" ").toLowerCase(),
  ]),
) as Record<Place, string>;
const SHARED_TEXT: Partial<Record<SettingsSection, string>> = Object.fromEntries(
  Object.entries(SHARED).map(([section, keys]) => [
    section,
    inEveryLanguage(keys).join(" ").toLowerCase(),
  ]),
);
/** A section's names, and its tabs', in every language: the query that is one of them comes first. */
const NAMES = Object.fromEntries(
  PLACES.map((place) => {
    const tab = tabOf(place);
    const keys = [SECTION_NAME[sectionOf(place)], ...(tab ? [TAB_NAME[tab]] : [])];
    return [place, inEveryLanguage(keys).map((name) => name.toLowerCase())];
  }),
) as Record<Place, string[]>;

/** Words found elsewhere, by the place they are in: the declared settings' (`declared.ts`). */
export type ExtraWords = Partial<Record<Place, string>>;

function sectionOf(place: Place): SettingsSection {
  return place.split("/")[0] as SettingsSection;
}
function tabOf(place: Place): SettingsTab | undefined {
  return place.split("/")[1] as SettingsTab | undefined;
}

interface Match {
  place: Place;
  /** Its own words hold the query, not only its section's. */
  own: boolean;
}

/** The places whose words, or the `extra` words, hold every word of `query`, in their order. */
function findPlaces(query: string, extra: ExtraWords): Match[] {
  const words = query.trim().toLowerCase().split(/\s+/);
  return PLACES.flatMap((place): Match[] => {
    const own = `${SEARCH_TEXT[place]} ${extra[place]?.toLowerCase() ?? ""}`;
    if (words.every((word) => own.includes(word))) return [{ place, own: true }];
    const shared = SHARED_TEXT[sectionOf(place)];
    return shared && words.every((word) => own.includes(word) || shared.includes(word))
      ? [{ place, own: false }]
      : [];
  });
}

/** The sections where every word of `query` is found, in the sidebar's order. */
export function findSections(query: string, extra: ExtraWords = {}): SettingsSection[] {
  const found = new Set(findPlaces(query, extra).map((match) => sectionOf(match.place)));
  return SECTIONS.filter((section) => found.has(section));
}

/** The place of each section the words are found in: the tab the query names, else the one whose own
 * words hold them, else its first. A section or tab the query names comes first; the rest keep the
 * sidebar's order. */
export function findPlace(query: string, extra: ExtraWords = {}): SettingsPlace[] {
  const asked = query.trim().toLowerCase();
  const score = (match: Match) => (NAMES[match.place].includes(asked) ? 2 : match.own ? 1 : 0);
  const best = new Map<SettingsSection, Match>();
  for (const match of findPlaces(query, extra)) {
    const section = sectionOf(match.place);
    const had = best.get(section);
    if (!had || score(match) > score(had)) best.set(section, match);
  }
  const matches = SECTIONS.flatMap((section) => best.get(section) ?? []);
  const named = matches.filter((match) => score(match) === 2);
  return [...named, ...matches.filter((match) => score(match) < 2)].map(({ place }) => {
    const section = sectionOf(place);
    const tab = tabOf(place);
    return tab ? { section, tab } : { section };
  });
}
