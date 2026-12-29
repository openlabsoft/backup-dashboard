import { language } from "@/i18n";
import type { S3 } from "@/lib/types";

// What is seen on the way to the keys of a cloud, by the step it belongs to. A screen of Google as it is, with everything of a person taken out of it;
// of the others a drawing with only what matters: `press` and what is chosen are marked in the order they are pressed, `rows` are what is copied and into which field.
export type Drawing = { menu?: string[]; on?: number; title: string; tabs?: string[]; tab?: number; fill?: [string, string][]; tick?: string[]; press?: string; rows?: [string, string, string][] };
export type Picture = { shot: string } | Drawing;

const shot = (name: string): Picture => ({ shot: `/guide/google-${name}-${language === "ko" ? "ko" : "en"}.webp` });
const HIDDEN = "••••••••••••";

export const googlePictures = (): Record<number, Picture> => ({
  1: shot("app"),
  // The window that comes after creating it. In other languages than Korean it is drawn.
  2: language === "ko" ? shot("made") : { title: "OAuth 2.0", rows: [["클라이언트 ID(Client ID)", "123456789012-abc….apps.googleusercontent.com", "클라이언트 ID"], ["클라이언트 보안 비밀번호(Client secret)", "GOCSPX-••••••••", "클라이언트 보안 비밀"]] },
  3: shot("api"),
});
// The same for a secret that is lost.
export const lostPictures = (): Record<number, Picture> => ({ 0: shot("client"), 1: shot("secret") });

const ENTRA = ["개요(Overview)", "인증(Authentication)", "인증서 및 암호(Certificates & secrets)", "API 사용 권한(API permissions)"];
export const PICTURES: Record<S3["kind"], Record<number, Drawing>> = {
  aws: {
    0: { menu: ["대시보드(Dashboard)", "사용자 그룹(User groups)", "사용자(Users)", "역할(Roles)"], on: 2, title: "사용자(Users)", press: "사용자 생성(Create user)" },
    1: { title: "권한 설정(Set permissions)", tick: ["직접 정책 연결(Attach policies directly)", "AmazonS3FullAccess"], press: "다음(Next)" },
    2: { title: "backup", tabs: ["권한(Permissions)", "그룹(Groups)", "보안 자격 증명(Security credentials)"], tab: 2, press: "액세스 키 만들기(Create access key)" },
    3: { title: "사용 사례(Use case)", tick: ["AWS 외부에서 실행되는 애플리케이션(Application running outside AWS)"], press: "다음(Next)" },
    4: { title: "액세스 키 검색(Retrieve access keys)", rows: [["액세스 키(Access key)", "AKIAABCDEFGHIJKLMNOP", "액세스 키"], ["비밀 액세스 키(Secret access key)", HIDDEN, "비밀 액세스 키"]] },
  },
  naver: {
    2: { menu: ["보안 관리", "접근 관리"], on: 1, title: "API 인증키 관리", press: "신규 API 인증키 생성" },
    3: { title: "API 인증키 관리", rows: [["Access Key ID", "ncp_iam_ABCDEFGHIJ", "Access Key ID"], ["Secret Key", HIDDEN, "Secret Key"]] },
  },
  b2: {
    0: { menu: ["Buckets", "Browse Files", "Application Keys"], on: 2, title: "Application Keys", press: "Add a New Application Key" },
    2: { title: "Add Application Key", fill: [["Name of Key", "backup"], ["Allow Access to Bucket(s)", "my-backup"]], tick: ["Allow List All Bucket Names", "Read and Write"], press: "Create New Key" },
    4: { title: "Application Keys", rows: [["keyID", "004abcdef1234560000000001", "keyID"], ["applicationKey", HIDDEN, "applicationKey"]] },
  },
  wasabi: {
    1: { menu: ["Buckets", "Access Keys", "Users"], on: 1, title: "Access Keys", press: "Create Access Key" },
    2: { title: "Access Keys", rows: [["Access Key", "ABCDEFGHIJKLMNOPQRST", "Access Key"], ["Secret Key", HIDDEN, "Secret Key"]] },
  },
  r2: {
    1: { menu: ["R2 Object Storage"], on: 0, title: "Account Details > API Tokens", press: "Manage" },
    3: { title: "Create Account API token", fill: [["Token name", "backup"]], tick: ["Object Read & Write", "Apply to specific buckets only"], press: "Create Account API Token" },
    4: { title: "S3", rows: [["Access Key ID", "abcdef0123456789abcdef0123456789", "Access Key ID"], ["Secret Access Key", HIDDEN, "Secret Access Key"]] },
  },
  azure: {
    2: { menu: ["개요(Overview)", "데이터 스토리지(Data storage)", "보안 + 네트워킹(Security + networking)", "액세스 키(Access keys)"], on: 3, title: "key1", press: "표시(Show)" },
    3: { title: "key1", rows: [["스토리지 계정 이름(Storage account name)", "mybackup", "저장소 계정 이름"], ["키(Key)", HIDDEN, "계정 키"]] },
  },
  onedrive: {
    0: { menu: ["앱 등록(App registrations)", "엔터프라이즈 앱(Enterprise apps)"], on: 0, title: "앱 등록(App registrations)", press: "새 등록(New registration)" },
    2: { menu: ENTRA, on: 1, title: "인증(Authentication)", tick: ["공용 클라이언트 흐름 허용(Allow public client flows)"], press: "저장(Save)" },
    3: { menu: ENTRA, on: 0, title: "개요(Overview)", rows: [["애플리케이션(클라이언트) ID", "12345678-90ab-cdef-1234-567890abcdef", "앱 ID"]] },
  },
  dropbox: {
    0: { title: "My apps", press: "Create app" },
    1: { title: "Create a new app on the DBX Platform", tick: ["Scoped access", "Full Dropbox"], fill: [["Name your app", "my-backup"]], press: "Create app" },
    2: { title: "my-backup", tabs: ["Settings", "Permissions", "Branding"], tab: 1, tick: ["files.metadata.read", "files.content.read", "files.content.write"], press: "Submit" },
    3: { title: "my-backup", tabs: ["Settings", "Permissions", "Branding"], tab: 0, rows: [["App key", "abcdefghij12345", "앱 키"]] },
  },
};
