import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import type { CollectionReference } from "@google-cloud/firestore";
import { FIXED } from "./fixed";
import { warn } from "./log";
import type { PhoneKey } from "./types";

export function seal(key: string, path: string, value: unknown) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), nonce);
  cipher.setAAD(Buffer.from(path));
  return Buffer.concat([nonce, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

export function unseal(key: string, path: string, box: unknown): Record<string, unknown> | undefined {
  try {
    if (typeof box !== "string" || !/^[\w-]+$/.test(box)) throw Error();
    const bytes = Buffer.from(box, "base64url");
    if (bytes.length < 29 || bytes.toString("base64url") !== box) throw Error();
    const cipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(path));
    cipher.setAuthTag(bytes.subarray(-16));
    const value = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* Never log a box or its contents. */ }
  warn("Invalid phone relay box");
}

async function connect({ project: projectId, email: clientEmail, privateKey }: PhoneKey, pc: string) {
  const { Firestore, FieldValue } = await import("@google-cloud/firestore");
  const { initializeApp, cert, deleteApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const app = initializeApp({ projectId, credential: cert({ projectId, clientEmail, privateKey }) }, randomUUID());
  const db = new Firestore({ projectId, credentials: { client_email: clientEmail, private_key: privateKey } });
  const root = db.collection("pcs").doc(pc);
  const member = (uid: string) => root.collection("phones").doc(uid);
  const auth = getAuth(app);
  return {
    db, member, auth, commands: root.collection("commands"), answers: root.collection("answers"),
    time: () => FieldValue.serverTimestamp(),
    close: () => Promise.allSettled([db.terminate(), deleteApp(app)]),
  };
}

export type Cloud = Awaited<ReturnType<typeof connect>>;
let current: { key: PhoneKey; pc: string; link: Promise<Cloud> } | undefined;
export function cloud(key: PhoneKey, pc: string) {
  if (current && current.key.privateKey === key.privateKey && current.key.project === key.project && current.key.email === key.email && current.pc === pc) return current.link;
  disconnect();
  const link = connect(key, pc);
  current = { key, pc, link };
  void link.catch(() => { if (current?.link === link) current = undefined; });
  return link;
}

export function disconnect() {
  void current?.link.then((c) => c.close(), () => {});
  current = undefined;
}

export async function revoke(key: PhoneKey, pc: string, uid: string) {
  const c = await connect(key, pc);
  try {
    const phone = c.member(uid);
    await phone.delete();
    await c.auth.deleteUser(uid).catch((e) => { if (e.code !== "auth/user-not-found") throw e; });
    for (const part of await phone.collection("state").listDocuments()) await part.delete();
    for (const collection of [c.commands, c.answers]) {
      for (const doc of (await collection.where("uid", "==", uid).get()).docs) await doc.ref.delete({ lastUpdateTime: doc.updateTime });
    }
  } finally { await c.close(); }
}

// All chunks and removal of surplus parts share one commit. Leave room for metadata.
export async function publish(c: Cloud, state: CollectionReference, key: string, value: object | null, previous?: number) {
  const box = value ? seal(key, state.path, value) : "";
  if (box.length > FIXED.relayBatch) {
    warn("Phone relay state exceeds batch size");
    return;
  }
  const count = Math.ceil(box.length / FIXED.relayPart), run = randomUUID();
  const batch = c.db.batch();
  for (let n = 0; n < count; n++) {
    batch.set(state.doc(String(n)), { at: c.time(), run, count, n, part: box.slice(n * FIXED.relayPart, (n + 1) * FIXED.relayPart) });
  }
  const old = previous ?? (await state.listDocuments()).length;
  for (let n = count; n < old; n++) batch.delete(state.doc(String(n)));
  if (count || old) await batch.commit();
  return count;
}
