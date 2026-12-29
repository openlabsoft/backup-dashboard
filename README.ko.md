# 백업 대시보드

[English](README.md) | **한국어**

## 관리형 백업 자동화 프로그램

**Node.js 웹 애플리케이션**

- **자동 백업:** 요일과 시간 예약
- **상태 확인:** 백업 기록, 다음 일정, 진행 상황
- **서버 백업:** 서버마다 공식 백업 방법 사용
- **깃, SVN 폴더:** 최신 버전으로 업데이트 후 백업
- **설정:** 서버 자동 검색, 설정 테스트
- **알림:** 백업 실패 시 메일, 메신저 알림
- **가격:** 개인, 회사 모두 무료 (MIT 라이선스)

![백업 대시보드 화면](docs/dashboard.png)

## 지원 목록

### 백업 데이터

- 모든 일반 폴더
- 깃, SVN 폴더 (업데이트 후 백업)
- 퍼포스 (Perforce Helix Core)
- SVN (Subversion, VisualSVN Server)
- Gitea
- Forgejo
- GitLab

### 백업 저장 위치

- 내 PC의 디스크, 외장 디스크
- 공유 폴더
- 구글 드라이브
- 원드라이브
- 드롭박스
- 아마존 S3
- 마이크로소프트 애저 (Blob Storage)
- 네이버 클라우드 (Object Storage)
- 백블레이즈 B2
- 와사비
- 클라우드플레어 R2

### 백업 파일 양식

- 덤프 (서버 공식 백업)
- 폴더 압축 (.zip)
- 폴더 그대로

### 알림

- 메일
- 슬랙
- 디스코드
- 텔레그램
- 마이크로소프트 팀즈
- 웹훅
- 카카오톡

### 운영체제

- 윈도우
- 맥
- 리눅스

### 언어

- 한국어
- 영어
- 그 외 62개 언어 (일부 번역)

## 설치

### 다운로드

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

### 실행 파일

- **윈도우:** `start.cmd`
- **맥:** `start.command`
- **리눅스:** `start.sh`

퍼포스, Gitea, SVN 서버 백업: 관리자 권한 필요

### 접속 주소

http://localhost:3011

### 필수 프로그램

- **Node.js 24 이상:** [윈도우](https://nodejs.org/en/download) · [맥](https://nodejs.org/en/download) · [리눅스](https://nodejs.org/en/download)
- **Git:** [윈도우](https://git-scm.com/download/win) · [맥](https://git-scm.com/download/mac) · [리눅스](https://git-scm.com/download/linux)

## 클로드, 코덱스 연결 (MCP)

- **연결:** 대시보드의 **MCP 연결** > **열쇠 만들기** > 나온 명령어를 터미널에서 실행
- **요청 예시:** "퍼포스 백업 설정해 줘", "백업 시작해 줘"
- **설치 요청 예시:** "https://github.com/openlabsoft/backup-dashboard 를 이 PC에 설치하고 실행해 줘. AGENTS.md를 먼저 읽어 줘."

## 더 보기

- [상세 설명서](docs/manual.ko.md)
- [문제 신고](https://github.com/openlabsoft/backup-dashboard/issues)
- [MIT 라이선스](LICENSE)

---

<sub>**베타 버전.** 사용 전 시험 백업과 복원 확인 권장. 서비스 로고: [Simple Icons](https://simpleicons.org). 상표권은 각 회사 소유.</sub>
