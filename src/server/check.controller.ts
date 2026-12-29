import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { openFolder, testPath } from "../lib/folder";
import { testHealth, testService } from "../lib/gitea";
import { testClient, testDriveFolder } from "../lib/google";
import { testAddress } from "../lib/perforce";
import { testRemote } from "../lib/remote";
import { read } from "../lib/store";
import type { CheckUse } from "../lib/types";
import { checkPrefix, remoteFields, text } from "../lib/validate";

type Question = { value?: unknown; use?: CheckUse; open?: boolean; job?: string; clientId?: unknown; clientSecret?: unknown; form?: Record<string, unknown> };

@Controller("api/check")
export class CheckController {
  // Tests one setting without saving anything; with open: true it shows the folder or file instead.
  @Post()
  @HttpCode(200)
  async check(@Body() body: Question = {}) {
    return { message: await this.ask(body) };
  }

  private async ask(body: Question): Promise<string> {
    const { value, use } = body;
    const { jobs } = await read();
    const job = jobs.find((j) => j.id === body.job);
    switch (use) {
      case "folder": case "gitea": case "perforce": case "svn": case "save": case "program": case "p4d": case "svnadmin": case "file":
        return body.open === true ? openFolder(value, use) : testPath(value, use);
      case "service": return testService(value);
      case "address": return testAddress(value);
      case "health": return testHealth(value);
      case "client": return testClient(job, body.clientId, body.clientSecret);
      case "drive": return testDriveFolder(job, value);
      case "prefix": {
        const prefix = text(value);
        if (!prefix) throw new Error("백업 파일 이름 접두사를 입력하세요.");
        checkPrefix(prefix, jobs.filter((j) => j !== job));
        return "정상입니다. 다른 백업과 겹치지 않습니다.";
      }
      case "remote": {
        // What is typed in the form now, or the saved settings.
        if (!body.form) {
          if (!job) throw new Error("없는 백업입니다.");
          return testRemote(job);
        }
        const remote = remoteFields(body.form);
        if (remote.via === "docker" ? !remote.container : !remote.host) throw new Error(remote.via === "docker" ? "컨테이너 이름을 입력하세요." : "SSH 주소를 입력하세요.");
        if (!remote.remotePath) throw new Error("서버 안의 위치를 입력하세요.");
        return testRemote({ type: body.form.type === "gitlab" ? "gitlab" : "forgejo", ...remote });
      }
      default: throw new Error("처리하지 못했습니다.");
    }
  }
}
