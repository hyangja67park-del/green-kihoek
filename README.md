# 그린기획 공식 홈페이지

포천 소재 도로·산업 안전반사경 제조업체 **그린기획**(대표 박건)의 B2B·관공서 납품용 정적 웹사이트입니다.

- 정식 공개 주소: https://green-kihoek.pages.dev/ (Cloudflare Pages Direct Upload · Production)
- 예전 GitHub Pages 사본: https://hyangja67park-del.github.io/green-kihoek/ — 검색 중복 방지를 위해 `index.html`에 `noindex, nofollow, noarchive` 적용(열람은 가능)
- 구성: `index.html` + `assets/css`, `assets/js`, `assets/img`, `assets/video`
- 빌드 도구 없이 GitHub Pages(main 브랜치 / 루트)로 바로 배포됩니다.

## 수정 안내

- 제품 정보(이름·규격·설명·사양)는 `assets/js/products.js`의 `PRODUCTS` 배열에서 수정합니다.
- 전화번호·주소는 `index.html`에서 `tel:+82315435226`, `tel:+82315435227` 두 번호를 함께 검색해 바꿉니다.
- 사진은 `assets/img/*.webp`(긴 변 700~1500px), 공정 영상은 `assets/video/deposition.mp4`(540×960, 약 1MB)입니다.

## 검수 기록

- 데스크톱 1440px / 모바일 390px 렌더링 확인, 콘솔 오류 없음, 가로 스크롤 없음
- 제품 필터·상세 모달·공정 탭·영상 재생·주소 복사 동작 확인
