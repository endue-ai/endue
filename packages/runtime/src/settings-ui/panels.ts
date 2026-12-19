import { LANGUAGES } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { append, type Child, h } from "../shell/dom";
import { EDGES } from "../shell/edges";
import { NAMES } from "../shell/names";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";
import { settingsIcon } from "./icons";
import { settingsLink } from "./link";
import { systemNoticesRow } from "./system-notices-row";

export const SECTIONS = [
  "account",
  "general",
  "brain",
  "voice",
  "phone",
  "appearance",
  "keyboard",
  "hands",
  "notifications",
  "accessibility",
  "apps",
  "connections",
  "market",
] as const;
export type SettingsSection = (typeof SECTIONS)[number];
export const description = (section: SettingsSection): SettingsCopy => `${section}Description`;
const TERMS: Record<SettingsSection, string> = {
  account:
    "account endue id profile name avatar picture email user language region time zone timezone notifications inbox sign in sign out login logout 계정 프로필 이름 아바타 사진 이메일 사용자 언어 지역 시간대 알림 인박스 로그인 로그아웃 회원가입",
  general:
    "general desk preferences Eris approvals ask confirm 일반 설정 정보 에리스 다시 묻지 않기 확인 승인 묻기",
  brain:
    "brain model llm eris local ollama lm studio llama.cpp vllm openrouter openai gemini groq key byok api connection fallback work 두뇌 모델 로컬 키 연결 작업 대신 되돌리기",
  voice:
    "eris voice listen listening hey wake word name follow-up sounds earcons speech hearing local Qwen3-TTS microphone hud overlay position words vocabulary work display threads strength calm chips 에리스 음성 듣기 이름 효과음 소리 계속 듣기 마이크 로컬 모델 위치 단어 작업 표시 실 세기 차분하게 값 조각",
  phone:
    "phone mobile iphone android qr code pair pairing wi-fi wifi local network remote talk 폰 휴대폰 핸드폰 스마트폰 모바일 페어링 와이파이 로컬 네트워크 원격",
  appearance:
    "appearance theme light dark system dark mode wallpaper live pond aurora edges buttons names labels 화면 테마 라이트 다크 자동 배경화면 라이브 연못 오로라 가장자리 버튼 이름 이름표",
  keyboard: "keyboard keys shortcuts bindings 키보드 단축키 키바인딩",
  hands:
    "hands hand gestures gesture camera motion pinch palm swipe 손 제스처 동작 모션 카메라 집기 손바닥",
  notifications: "notifications focus do not disturb system background 알림 방해금지 집중 시스템",
  accessibility: "accessibility contrast motion animation 손쉬운 사용 대비 동작 애니메이션",
  apps: "apps app options 앱 옵션",
  connections:
    "connections connectors accounts token github sources sync 연결 커넥터 계정 토큰 동기화 소스",
  market: "market install views packs apps themes store 마켓 설치 뷰 팩 앱 테마",
};
const SECTION_COPY: Record<SettingsSection, readonly SettingsCopy[]> = {
  account: ["account", "accountDescription"],
  general: [
    "general",
    "generalDescription",
    "device",
    "personalization",
    "local",
    "initFile",
    "initHint",
    "openInit",
    "erisApprovals",
    "erisApprovalsLevel",
    "erisApprovalsHint",
    "erisApprovalsImportant",
    "erisApprovalsEvery",
    "erisApprovalsNever",
    "erisSendPause",
    "erisSendPauseHint",
    "erisSendPauseOff",
    "erisSendPause3",
    "erisSendPause5",
    "erisSendPause10",
  ],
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
    "edgesGroup",
    "edges",
    "edgesHint",
    "edgesOne",
    "edgesAll",
    "names",
    "namesHint",
    "namesWeek",
    "namesAlways",
    "namesOff",
  ],
  keyboard: [
    "keyboard",
    "keyboardDescription",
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
  voice: [
    "voice",
    "voiceDescription",
    "erisListen",
    "erisName",
    "erisFollowUp",
    "erisEarcons",
    "erisHud",
    "erisIsland",
    "erisSees",
    "erisContext",
    "erisContextSkip",
    "erisWordsGroup",
    "erisWords",
    "erisManner",
    "erisAddress",
    "erisTalk",
    "erisAnswers",
    "erisApprovalsLink",
  ],
  brain: ["brain", "brainDescription"],
  phone: ["phone", "phoneDescription", "phone.title", "phone.page", "phone.pair", "phone.devices"],
  hands: ["hands", "handsDescription"],
  notifications: [
    "notifications",
    "notificationsDescription",
    "behavior",
    "dnd",
    "dndHint",
    "historyHint",
  ],
  accessibility: [
    "accessibility",
    "accessibilityDescription",
    "display",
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
  apps: ["apps", "appsDescription", "appsEmpty", "appsOnOff", "appsOnOffHint", "openApps"],
  connections: ["connections", "connectionsDescription"],
  market: ["market", "marketDescription"],
};
const SEARCH_TEXT = Object.fromEntries(
  SECTIONS.map((section) => [
    section,
    [
      TERMS[section],
      ...SECTION_COPY[section].flatMap((key) => LANGUAGES.map((lang) => settingsText(lang, key))),
    ]
      .join(" ")
      .toLowerCase(),
  ]),
) as Record<SettingsSection, string>;
/** The sections whose copy, or the `extra` words (the declared settings'), hold every word. */
export function findSections(
  query: string,
  extra: Partial<Record<SettingsSection, string>> = {},
): SettingsSection[] {
  const words = query.trim().toLowerCase().split(/\s+/);
  return SECTIONS.filter((section) => {
    const text = `${SEARCH_TEXT[section]} ${extra[section]?.toLowerCase() ?? ""}`;
    return words.every((word) => text.includes(word));
  });
}

/** What a panel shows besides its hand-written rows: General's generated rows and init.yaml,
 * Appearance's way to the theme studio (in the panel, so it keeps the gap between groups). */
export interface PanelExtras {
  general?: Child[];
  appearance?: Child[];
}

export function settingsPanel(
  section: SettingsSection,
  settings: Settings,
  language: SettingsLanguage,
  navigate: (section: SettingsSection) => void,
  extras: PanelExtras = {},
): HTMLElement {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const group = (title: SettingsCopy, ...rows: HTMLElement[]) =>
    h(
      "section",
      { class: "settings-group" },
      h("h3", {}, tr(title)),
      h("div", { class: "settings-group-rows" }, rows),
    );
  const row = (title: SettingsCopy, hint: SettingsCopy | undefined, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row" },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, tr(title)),
        hint ? h("p", {}, tr(hint)) : null,
      ),
      control,
    );
  /** A choice of a setting's values; `read` turns the chosen one into the value kept. */
  const select = (
    key: string,
    title: SettingsCopy,
    choices: [string, SettingsCopy][],
    read: (value: string) => unknown = (value) => value,
  ) => {
    const el = h(
      "select",
      {
        "aria-label": tr(title),
        "data-key": key,
        onChange: () => settings.set(key, read(el.value)),
      },
      choices.map(([value, label]) => h("option", { value }, tr(label))),
    );
    el.value = String(settings.get<unknown>(key));
    return el;
  };
  const link = (target: SettingsSection, label: SettingsCopy = target) =>
    settingsLink(target, tr(label), navigate);
  const el = h("div", { class: "settings-panel-body" });
  if (section === "general") {
    append(el, [
      h(
        "div",
        { class: "settings-about" },
        h(
          "div",
          { class: "settings-app-icon", "aria-hidden": "true" },
          settingsIcon("general", 40),
        ),
        h("h2", {}, "endue"),
        h("p", {}, tr("device")),
      ),
      group(
        "personalization",
        link("appearance"),
        link("keyboard", "shortcuts"),
        link("accessibility"),
      ),
      // How often Eris's changes wait for the person (ADR 0464); agents cannot change it.
      group(
        "erisApprovals",
        row(
          "erisApprovalsLevel",
          "erisApprovalsHint",
          select("desk.eris.approvals", "erisApprovalsLevel", [
            ["important", "erisApprovalsImportant"],
            ["every", "erisApprovalsEvery"],
            ["never", "erisApprovalsNever"],
          ]),
        ),
        // Her own send counts down instead of asking for the number (ADR 0786).
        row(
          "erisSendPause",
          "erisSendPauseHint",
          select(
            "desk.eris.send-pause",
            "erisSendPause",
            [
              ["0", "erisSendPauseOff"],
              ["3", "erisSendPause3"],
              ["5", "erisSendPause5"],
              ["10", "erisSendPause10"],
            ],
            Number,
          ),
        ),
      ),
      extras.general ?? [],
      h("p", { class: "settings-footnote" }, tr("local")),
    ]);
  } else if (section === "appearance") {
    const current = settings.get<string>("desk.theme.scheme");
    el.append(
      group(
        "appearance",
        h(
          "div",
          { class: "settings-appearances", role: "group", "aria-label": tr("appearance") },
          (["light", "dark", "system"] as const).map((scheme) =>
            h(
              "button",
              {
                type: "button",
                class: `settings-appearance-choice${current === scheme ? " selected" : ""}`,
                "aria-pressed": String(current === scheme),
                "data-key": `appearance-${scheme}`,
                onClick: () => settings.set("desk.theme.scheme", scheme),
              },
              h(
                "span",
                { class: `settings-preview ${scheme}`, "aria-hidden": "true" },
                h("i", {}),
                h("b", {}, h("i", {}), h("i", {}), h("i", {})),
              ),
              h("span", {}, tr(scheme)),
            ),
          ),
        ),
      ),
      h("p", { class: "settings-footnote" }, tr("systemHint")),
      group(
        "wallpaper",
        row(
          "wallpaper",
          "wallpaperHint",
          select("desk.wallpaper.scene", "wallpaper", [
            ["theme", "wallpaperTheme"],
            ["grid", "wallpaperGrid"],
            ["pond", "wallpaperPond"],
            ["aurora", "wallpaperAurora"],
          ]),
        ),
      ),
      // Each thing in one place on the desk's edges (ADR 0816), named in a new desk's first week.
      group(
        "edgesGroup",
        row(
          "edges",
          "edgesHint",
          select(EDGES, "edges", [
            ["one", "edgesOne"],
            ["all", "edgesAll"],
          ]),
        ),
        // Words under the edges' buttons for a new desk's first week (ADR 0817).
        row(
          "names",
          "namesHint",
          select(NAMES, "names", [
            ["week", "namesWeek"],
            ["always", "namesAlways"],
            ["off", "namesOff"],
          ]),
        ),
      ),
    );
    append(el, extras.appearance ?? []);
  } else if (section === "notifications") {
    const enabled = settings.get<boolean>("desk.notify.dnd");
    el.append(
      group(
        "behavior",
        row(
          "dnd",
          "dndHint",
          h(
            "button",
            {
              class: "settings-toggle",
              type: "button",
              role: "switch",
              "aria-label": tr("dnd"),
              "aria-checked": String(enabled),
              "data-key": "dnd",
              onClick: () => settings.set("desk.notify.dnd", !enabled),
            },
            h("span", {}),
          ),
        ),
        systemNoticesRow(settings, language),
      ),
      h("p", { class: "settings-footnote" }, tr("historyHint")),
    );
  } else if (section === "accessibility") {
    el.append(
      group(
        "display",
        row(
          "contrast",
          "contrastHint",
          select("desk.theme.contrast", "contrast", [
            ["system", "followSystem"],
            ["normal", "normal"],
            ["high", "high"],
          ]),
        ),
        row(
          "motion",
          "motionHint",
          select("desk.theme.motion", "motion", [
            ["system", "followSystem"],
            ["reduce", "reduce"],
            ["full", "full"],
          ]),
        ),
      ),
    );
  }
  return el;
}
