/** Showing the user's workers is a desk action even while the brain is busy or offline. */
export function wantsHelpers(text: string): boolean {
  const line = text
    .trim()
    .replace(/[.!?。！？]+$/, "")
    .trim();
  return (
    /^(?:please\s+)?(?:show|list|open)(?:\s+me)?\s+(?:(?:the|your|my|active|running|working|delegated|eris['’]s)\s+)*(?:sub[- ]?agents|helpers|workers)(?:\s+please)?$/i.test(
      line,
    ) ||
    /^(?:에리스(?:의|가)?\s*)?(?:(?:작업\s*중인|실행\s*중인|하위|위임한)\s*)+에이전트(?:들)?(?:의?\s*(?:목록|현황|상태))?(?:을|를)?\s*(?:보여\s*(?:줘|주세요|줄래)|열어\s*(?:줘|주세요)|보기)$/u.test(
      line,
    )
  );
}
