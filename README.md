# shelf of us

세 친구의 공유 책장. `docs/`는 화면(GitHub Pages), `netlify/functions/api.mts`는 저장 서버(Netlify)예요.

- 서버 환경 변수: `MEMBERS`(닉네임 셋, 쉼표로 구분), `YES24_API_KEY`
- 로컬 실행: `npm install` 후 두 변수를 넣고 `npm run dev`
- 알림: `docs/sw.js`가 받고 `netlify/lib/push.mts`가 보내요. 약속 전날 저녁 8시 알림은 `netlify/functions/remind.mts`예요.
- 도서 정보·이미지: 예스24
