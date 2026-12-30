import { tr } from "@/i18n";

export type Tool = "Claude" | "Codex";

export function connection(tool: Tool, key: string) {
  const url = new URL("/api/mcp", location.origin).href;
  if (!/^https?:\/\/[a-z0-9.:[\]-]+\/api\/mcp$/i.test(url)) throw new Error("연결 주소 확인 필요");
  if (tool === "Codex") {
    return [
      tr("백업 대시보드 MCP 연결. 아래 내용을 코덱스 설정에 추가"),
      "[mcp_servers.backup-dashboard]",
      `url = "${url}"`,
      `http_headers = { "Authorization" = "Bearer ${key}" }`,
    ].join("\n");
  }
  return [
    tr("백업 대시보드 MCP 연결. 아래 명령어 실행"),
    `claude mcp add --transport http backup-dashboard ${url} --header "Authorization: Bearer ${key}"`,
  ].join("\n");
}
