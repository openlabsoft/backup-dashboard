# 백업 대시보드

[English](README.md) | **한국어**

## 저장소 서버와 폴더를 정한 시간에 자동으로 백업

퍼포스, SVN, Gitea, Forgejo, GitLab과 일반 폴더를 디스크, 공유 폴더, 클라우드 아홉 곳에 백업합니다.

- **시간만 정하면** 백업은 알아서 합니다. 무엇을 언제 백업했는지, 다음은 언제인지, 지금 어디까지 됐는지 다 보입니다.
- **저장소 서버를 전문적으로 지원합니다.** 서버마다 맞는 방법으로 백업합니다.
- **깃, SVN 폴더는 최신으로 받고** 백업할 수 있습니다.
- **설정이 편합니다.** 서버를 저절로 찾아 빈칸을 채우고, 맞게 넣었는지 바로 알려 줍니다.
- **문제가 생기면** 메일이나 메신저로 바로 알려 줍니다.
- **공짜입니다.** 집에서도, 회사에서도. MIT 라이선스 오픈 소스입니다.

![예시 백업을 넣은 화면](docs/dashboard.png)

## 지원 목록

| | |
|---|---|
| **데이터** | 모든 일반 폴더, 퍼포스, SVN, Gitea, Forgejo, GitLab |
| **저장할 곳** | 디스크, 외장 디스크, 공유 폴더, 구글 드라이브, 원드라이브, 드롭박스, 아마존 S3, 마이크로소프트 애저, 네이버 클라우드, 백블레이즈 B2, 와사비, 클라우드플레어 R2 |
| **백업 파일 양식** | 덤프, 폴더 압축, 폴더 그대로 |
| **알림** | 메일, 슬랙, 디스코드, 텔레그램, 팀즈, 웹훅, 카카오톡 |
| **운영체제** | 윈도우, 맥, 리눅스 |
| **언어** | 64개 (한국어와 영어는 전부, 나머지는 주요 글) |

## 설치

[Node.js와 Git](#필수로-설치할-것)이 있어야 합니다.

**1. 받기**

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

**2. 실행하기**

새로 생긴 `backup-dashboard` 폴더에서 이것만 실행하세요. 나머지는 알아서 설치하고 켜집니다.

| | 실행할 것 | 퍼포스, Gitea, SVN 서버를 백업할 때 |
|---|---|---|
| **윈도우** | `start.cmd` 더블클릭 | 오른쪽 단추로 눌러 **관리자 권한으로 실행** |
| **맥** | `./start.sh` 또는 `start.command` 더블클릭 | `sudo ./start.sh` |
| **리눅스** | `./start.sh` | `sudo ./start.sh` |

실행한 PC에서 http://localhost:3011 을 엽니다.

### 필수로 설치할 것

| | Node.js (24 이상) | Git |
|---|---|---|
| **윈도우** | [내려받기](https://nodejs.org/en/download) | [내려받기](https://git-scm.com/download/win) |
| **맥** | [내려받기](https://nodejs.org/en/download) | [내려받기](https://git-scm.com/download/mac) |
| **리눅스** | [내려받기](https://nodejs.org/en/download) | [내려받기](https://git-scm.com/download/linux) |

## 클로드, 코덱스 연결 (MCP)

1. 대시보드의 **MCP 연결**에서 **열쇠 만들기**를 누릅니다.
2. 나온 명령을 한 번 실행합니다.
3. 말로 시킵니다. "퍼포스 백업 설정해 줘", "백업 시작해 줘"

설치도 맡길 수 있습니다.

> https://github.com/openlabsoft/backup-dashboard 를 이 PC에 설치하고 켜 줘. AGENTS.md를 먼저 읽어 줘.

## 더 보기

[설명서](docs/manual.ko.md) · [MIT 라이선스](LICENSE) · [문제 알리기](https://github.com/openlabsoft/backup-dashboard/issues)

---

<sub>**베타 버전입니다.** 먼저 시험 백업을 하고, 백업 하나를 직접 되살려 보세요. 마크는 [Simple Icons](https://simpleicons.org)에서 가져왔고, 상표는 각 회사의 것입니다.</sub>
