import type { Drive } from "./types";

// Whose account each connected cloud is, by the pass of the connection. Read along with its free room, and only kept here in memory.
// The page asks for it by itself and shows it beside each cloud store. Never put it into a card, a file, a record or a message.
const mails = new Map<string, string>(); // "": it does not tell

export const knowsAccount = (pass: string | undefined) => !!pass && mails.has(pass);
export function keepAccount(pass: string | undefined, mail: unknown) {
  if (pass) mails.set(pass, typeof mail === "string" && /^[^\s@]+@[^\s@]+$/.test(mail) ? mail.slice(0, 254) : "");
}
// The same connection with a new pass.
export function moveAccount(before: string, pass: string) {
  const mail = mails.get(before);
  if (mail === undefined) return;
  mails.delete(before);
  mails.set(pass, mail);
}
export const accountMail = ({ s3, refreshToken }: Drive) => mails.get((s3 ? s3.secretKey : refreshToken) ?? "") || undefined;
