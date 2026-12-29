import { ask } from "./ask";

// Opens the sign-in of Google in a small window. `address` asks the program where that is. Gives back what to tell.
export async function signIn(address: () => Promise<string>): Promise<string> {
  const page = window.open("", "_blank", `popup,width=560,height=820,left=${Math.max(0, screenX + (outerWidth - 560) / 2)},top=${Math.max(0, screenY + (outerHeight - 820) / 2)}`); // opened before waiting, or the browser blocks it
  try {
    const url = await address();
    if (!page) return "새 창 차단됨. 브라우저에서 이 페이지의 팝업 허용 필요";
    page.opener = null;
    page.location.replace(url);
    return "새 창에서 구글 로그인과 허용 대기 중";
  } catch (e) {
    page?.close();
    return (e as Error).message;
  }
}

// With a new client: the old one and its connection stay until Google has said yes to the new one.
export const signInWith = (job: string, place: string, clientId: string, clientSecret: string) => signIn(async () => {
  const { url } = await ask<{ url: string }>(`/api/jobs/${job}/connect`, "POST", { place, clientId, clientSecret });
  if (new URL(url).searchParams.get("client_id") !== clientId) throw new Error("그 PC의 프로그램 버전업 필요");
  return url;
});
