# Eris while the screen is shared: by-hand check on a Mac

One rule covers every surface Eris draws over other apps (ADR 0632): while the screen is shared or
recorded, nothing of hers shows, unless Settings › Eris › Talk › When she speaks › While the screen
is shared says to keep showing them. Hiding is the rule, because macOS 15.4 and later capture
windows that ask to stay out of a share. Run this on macOS 15.4 or later, with Listening on.

## Setup

1. Start a call that can share the screen (Zoom, Google Meet in Safari or Chrome, or FaceTime), or
   start a screen recording (⇧⌘5, Record Entire Screen).
2. Keep a second device in the call, or open the recording afterwards, to see what was shared.

## Each surface

| Surface | How to make it show | While sharing, with the default | Back after sharing | With "keep showing" |
| --- | --- | --- | --- | --- |
| HUD (VC-04) | Say "Eris", then a command | Hidden on screen and in the share | The last view comes back | Shows; may appear in the share |
| Overlay marks (JV-07a) | Hands-free numbers over what can be pressed, or ask her to point at something | Hidden on screen and in the share | The numbers come back; a ring that timed out does not | Shows; may appear in the share |
| Answer cards (JV-07b, #1277) | Ask for something easier seen than said, for example "이번 주 일정 몇 개인지 요일별로 차트로 보여줘"; a card with a chart shows beside her | Not shown (she still says the answer); a card already showing goes | Does not come back by itself; "그거 저장해" still keeps the last card as a view | Shows; may appear in the share |
| Progress lines (JV-25, #1322) | Before sharing, say "Eris", then ask for a task of three or more steps (for example two notes and a reminder); while she works the HUD shows how far along she is, for example "3개 중 1개 · 33%" or "아직 하고 있어요" | Hidden on screen and in the share; spoken milestones also stop, as her voice waits while sharing | The latest count comes back while she still works | Shows; may appear in the share |
| Her threads outside the desk (ADR 0790) and line chips | Ask her to read Notes with its window open beside the desk: a calm thread reaches it over other apps; on the desk a chip carries her line | Hidden on screen and in the share, the desk's chips too | Come back while she still works | Shows; may appear in the share |

## Also check

- Settings › When she speaks says "화면 공유·녹화 중" in its state line while sharing, and the line
  names headphones or speakers as the output changes (plug in wired headphones, connect AirPods).
- After she speaks first, say "그땐 말하지 마": she answers that she will wait at such moments, and
  the notes row counts one more. In the same app and moment she then stays quiet; Forget frees her.
- Say "왜 지금 말했어?" right after she speaks first: she names what was clear and what this
  computer cannot tell.

Record the macOS version, the call app and each row's result in the PR or issue that ran it.
