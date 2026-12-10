# 징검다리 AI Shorts Studio

GitHub Pages의 [스튜디오 화면](https://limjongtaek19-collab.github.io/shorts/)은 모바일 UI와 Edits 안내를 제공합니다. 영상 제작에는 Python, FFmpeg, Noto CJK 글꼴과 OpenAI API가 필요합니다. 제작 서버도 동일한 `/shorts/` 화면을 제공하므로, 실사용자는 제작 서버의 HTTPS 주소를 엽니다.

## 제작 서버

저장소 루트에서 컨테이너 이미지를 빌드합니다.

```sh
docker build -f studio-server/Dockerfile -t jinggeomdari-shorts .
docker run --rm -p 3000:3000 -e OPENAI_API_KEY -e STUDIO_ACCESS_TOKEN jinggeomdari-shorts
```

컨테이너에 전달하기 전 서버의 비밀 설정에 `OPENAI_API_KEY`와 `STUDIO_ACCESS_TOKEN`을 등록합니다. 접속 암호에는 32바이트 이상의 무작위 값을 사용합니다. 운영 배포는 HTTPS로 연결하고, 사용자에게는 스튜디오 접속 암호만 별도로 전달합니다. 생성은 한 번에 한 건씩 처리되며, 결과는 최대 16건을 임시 보관합니다. 서버 재시작 시 작업 목록이 초기화되므로 완성된 MP4는 휴대전화에 저장합니다.

OpenAI 프로젝트에는 대본, 이미지, TTS 모델을 사용할 권한과 사용 한도가 필요합니다. 네이버 모바일 글 주소 변환을 지원합니다. 공개 HTTPS 페이지에 접근할 수 없거나 글 본문이 자바스크립트로만 표시되는 경우에는 주제를 입력해 제작할 수 있습니다.

## Edits와 Instagram

Meta의 공개 Edits 안내 및 Instagram 개발자 문서에서 Edits 프로젝트 생성이나 파일 가져오기를 지원하는 공개 API를 확인하지 못했습니다. MP4를 다운로드한 뒤 Edits 새 프로젝트에서 불러옵니다. Android Chrome은 설치된 패키지 실행을 시도하고 Google Play 주소를 대체 경로로 사용합니다. 파일 공유를 지원하는 브라우저는 안드로이드 공유 메뉴로 MP4를 전달할 수 있습니다.

Instagram 콘텐츠 게시 API는 별도 제품입니다. 프로페셔널 계정과 게시 권한이 있는 Meta 앱으로 릴스를 게시할 수 있습니다. 스튜디오는 사용자가 Edits 또는 Instagram에서 게시를 완료하도록 연결합니다.

- [Meta Edits 공식 소개](https://about.fb.com/news/2025/04/introducing-edits-streamlined-video-creation-app/)
- [Instagram 콘텐츠 게시 API](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- [Edits Android 앱](https://play.google.com/store/apps/details?id=com.instagram.basel)
- 화면 예시용 풍경 사진은 [Unsplash](https://images.unsplash.com/photo-1470770841072-f978cf4d019e)에서 가져왔습니다.

## 테스트

`python -m unittest discover -s studio-server`는 로컬 테스트 음원으로 FFmpeg 합성, 한글 자막 생성과 40~60초 H.264/AAC 세로형 MP4를 확인합니다. 실제 OpenAI 요청은 서버에 키를 설정한 뒤 화면에서 제작하여 확인합니다.
