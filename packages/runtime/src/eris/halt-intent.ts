/**
 * A typed "stop everything" or "resume" (JV-10): a desk action, with or without a brain, as the
 * spoken grammar hears it (desk-spoken's StopAll and ResumeAll rules, the desk's six languages).
 */
export const STOP_ALL = "desk.eris.stop-all";
export const RESUME_ALL = "desk.eris.resume-all";

const STOP = [
  "전부 멈춰",
  "다 멈춰",
  "모두 멈춰",
  "전부 그만",
  "다 그만",
  "모두 그만",
  "전부 중지",
  "전부 정지",
  "stop everything",
  "stop all",
  "stop it all",
  "halt everything",
  "全部止めて",
  "全部ストップ",
  "すべて止めて",
  "全部やめて",
  "全部停止",
  "全部停下",
  "都停下",
  "全都停下",
  "arrête tout",
  "stop tout",
  "tout arrêter",
  "arrêtez tout",
  "alles stoppen",
  "stopp alles",
  "alles anhalten",
  "halt alles an",
];
const RESUME = [
  "재개해",
  "재개",
  "전부 재개해",
  "다 재개해",
  "계속해",
  "멈춤 풀어",
  "resume",
  "resume everything",
  "resume all",
  "carry on",
  "再開して",
  "全部再開して",
  "すべて再開して",
  "再開",
  "全部恢复",
  "恢复",
  "都恢复",
  "恢复一切",
  "reprends tout",
  "reprends",
  "tout reprendre",
  "reprenez tout",
  "alles fortsetzen",
  "fortsetzen",
  "mach weiter",
  "weitermachen",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，「」"'“”‘’«»]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const STOPS = new Set(STOP.map(plain));
const RESUMES = new Set(RESUME.map(plain));

/** The command a typed line is, when it says "stop everything" or "resume"; else null. */
export function haltIntent(text: string): typeof STOP_ALL | typeof RESUME_ALL | null {
  const line = plain(text);
  if (STOPS.has(line)) return STOP_ALL;
  if (RESUMES.has(line)) return RESUME_ALL;
  return null;
}
