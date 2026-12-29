import nodemailer from "nodemailer";
import { Final } from "./notify-base";
import type { MailWay } from "./types";

export const MAIL_HOST = "smtp.gmail.com"; // when no other is given

export async function sendMail(m: MailWay, title: string, words: string) {
  const [host, port = "465"] = m.host.split(":");
  const way = nodemailer.createTransport({ host, port: Number(port), secure: port !== "587" && port !== "25", requireTLS: true, auth: { user: m.user, pass: m.password }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 });
  try {
    await way.sendMail({ from: { name: "백업 대시보드", address: m.user }, to: m.to.split(/\s*,\s*/), subject: title, text: words });
  } catch (e) {
    const { code, responseCode = 0 } = e as { code?: string; responseCode?: number };
    // The answer of the server can hold the address, never the password; still only what helps is told.
    if (code === "EAUTH" && (responseCode < 400 || responseCode >= 500)) throw new Final(host === MAIL_HOST ? "구글이 로그인을 받아 주지 않았습니다. 메일 주소와 앱 비밀번호를 확인하세요. 구글 비밀번호를 바꾸면 앱 비밀번호도 새로 만들어야 합니다." : "메일 서버가 로그인을 받아 주지 않았습니다. 주소와 비밀번호를 확인하세요.");
    if (responseCode >= 500) throw new Final(`메일 서버가 메일을 받지 않았습니다. (${responseCode})`);
    throw new Error(`메일 서버에 연결할 수 없습니다. (${code ?? (responseCode || "응답 없음")})`);
  } finally {
    way.close();
  }
}
