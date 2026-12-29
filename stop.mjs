// Stops the dashboard: leaves a file for it in the data folder and waits until it is off. A backup that runs is not cut off.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const root = import.meta.dirname;
const file = path.join(process.env.BACKUP_DATA_DIR || path.join(root, "data"), "stop");
const { port } = JSON.parse(fs.readFileSync(path.join(root, "settings.json"), "utf8").replace(/^\uFEFF/, ""));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const isOn = () =>
  new Promise((done) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => { socket.destroy(); done(true); }).once("error", () => done(false));
  });
function end(text, code = 0) {
  fs.rmSync(file, { force: true });
  console.log(text);
  process.exit(code);
}

if (!(await isOn())) end("The dashboard is not running. / 대시보드가 이미 꺼져 있음");
try {
  fs.writeFileSync(file, "");
} catch {
  console.log("No right to write to the data folder. Administrator rights are needed. / 관리자 권한 필요");
  process.exit(1);
}
let read = 0;
for (let n = 0; n < 40; n++) {
  await wait(500);
  if (!(await isOn())) end("Stopped. / 중지 완료");
  if (!fs.existsSync(file) && ++read > 10) end("Not stopped: a backup or an update is running. / 백업 또는 버전업 중이라 중지하지 않음", 1);
}
end("The dashboard did not answer. / 대시보드가 응답하지 않음", 1);
