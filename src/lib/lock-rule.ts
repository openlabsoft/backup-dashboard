// What a password for a cloud can be. Only what every keyboard and every command line has: it may have to be typed where this program is not. Empty: it is all right.
export const LOCK_LEAST = 8, LOCK_MOST = 128;
export function lockNo(pass: string, again: string): string {
  if (pass.length < LOCK_LEAST || pass.length > LOCK_MOST) return `클라우드 백업 암호는 ${LOCK_LEAST}~${LOCK_MOST}자`;
  if (!/^[!-~]([ -~]*[!-~])?$/.test(pass)) return "클라우드 백업 암호는 영어, 숫자, 기호만 가능";
  return pass === again ? "" : "클라우드 백업 암호가 서로 다름";
}