> 이 문서는 [영문판](../../../CONTRIBUTING.md)을 옮긴 번역본이며, 내용이 다르면 영문판이 우선합니다.

# endue에 기여하기

도와주셔서 감사합니다. `endue-ai/endue`에는 출시된 버전마다의 소스가 있습니다. 개발은 팀의 저장소에서 하고, 출시할 때마다
커밋 하나로 이곳에 옵니다(ADR 1003). 여기에 병합한 변경은 다음 출시 때 사라지므로, 이 저장소는 풀 리퀘스트가 아니라 이슈를
받습니다.

## 도움이 되는 것

- **버그**: "Bug report" 양식으로 이슈를 엽니다. 문제가 드러나는 가장 짧은 순서가 가장 큰 도움이 됩니다.
- **바라는 것**: "Feature request" 양식으로 이슈를 열고 무엇을 하고 싶은지 적습니다.
- **찾아낸 해결책**: 어디가 잘못됐고 무엇을 바꾸면 되는지 이슈에 적습니다. 변경은 팀이 작성하고, 출시와 함께 나옵니다.
- **마켓에 올릴 테마, 디자인 시스템, 보기**: 이슈를 열고 묶음을 첨부합니다. 순서는 `market/themes/README.md`와 그 옆
  폴더에 있습니다.
- **질문이나 보여 주고 싶은 앱**: GitHub Discussions에 올립니다.
- **보안 약점**: 이슈에 쓰지 않습니다. 비공개로 제보하는 방법은 `SECURITY.md`에 있습니다.

## 직접 빌드하기

먼저 `AGENTS.md`를 읽어 주십시오. 사람과 AI 에이전트가 함께 따르는 저장소 지도, 명령, 규칙이 들어 있습니다. 모든 작업은 CI가
사용하는 것과 같은 진입점인 `just`를 거칩니다.

```bash
just dev       # run the desktop app
just test      # unit tests (Rust and TypeScript)
just check     # formatting, lints and types
just codegen   # regenerate types from specs/
```

endue를 고쳐 Apache-2.0으로 나눌 수 있습니다. 이름과 모습은 자신의 것이어야 하며, 자세한 내용은 `TRADEMARK.md`에 있습니다.

## 라이선스

endue를 위해 보낸 글, 코드, 묶음은 라이선스 5조에 따라 Apache-2.0으로 라이선스되고, 묶음은 그 안에 적힌 라이선스를 따릅니다.
`brand/`의 파일은 기여를 받지 않습니다. 자세한 내용은 `TRADEMARK.md`에 있습니다.
