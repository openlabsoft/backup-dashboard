import { tr } from "@/i18n";

export type Tool = "Claude" | "Codex";

// A chat transcript or shell history may retain the command. Only the local file contains the key.
export function connection(tool: Tool, key: string) {
  const url = new URL("/api/mcp", location.origin).href;
  if (!/^https?:\/\/[a-z0-9.:[\]-]+\/api\/mcp$/i.test(url)) throw new Error("연결 주소 확인 필요");
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const file = `backup-dashboard-${id}.key`;
  const marker = `BD_SETUP_${id.replaceAll("-", "_")}`;
  const steps = [
    "const fs=require('node:fs'),path=require('node:path'),home=require('node:os').homedir()",
    `const file=path.join(home,'Downloads','${file}')`,
    "const key=fs.readFileSync(file,'utf8').trim()",
    "if(/^bd_[a-zA-Z0-9_-]{43}$/.test(key)===false)throw Error('Invalid MCP key file')",
    "const run=(cmd,args)=>require('node:child_process').execFileSync(cmd,args,{stdio:'ignore'})",
    ...(tool === "Claude" ? [
      `run('claude',['mcp','add','--transport','http','backup-dashboard','${url}','--header','Authorization: Bearer '+key])`,
    ] : [
      // Codex accepts an environment variable name, not a literal bearer token. Let the CLI
      // manage the server entry, then replace only our unique marker with the local header.
      `run('codex',['mcp','add','backup-dashboard','--url','${url}','--bearer-token-env-var','${marker}'])`,
      "const cfg=path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'config.toml')",
      "const data=fs.readFileSync(cfg,'utf8'),q=String.fromCharCode(34)",
      `const line='bearer_token_env_var = '+q+'${marker}'+q`,
      "if(data.indexOf(line)<0||data.indexOf(line)<data.lastIndexOf(line))throw Error('Unexpected Codex configuration')",
      "const temp=cfg+'.'+path.basename(file)",
      "const fd=fs.openSync(temp,'wx',0o600)",
      "try{try{fs.writeFileSync(fd,data.replace(line,'http_headers = { Authorization = '+q+'Bearer '+key+q+' }'))}finally{fs.closeSync(fd)}fs.renameSync(temp,cfg)}finally{fs.rmSync(temp,{force:true})}",
    ]),
    "fs.unlinkSync(file)",
  ];
  const command = `node -e "try{${steps.join(";")}}catch{console.error('MCP setup failed');process.exitCode=1}"`;
  return {
    text: `${tr("백업 대시보드 MCP 연결. 아래 명령어 실행")}\n${command}`,
    download() {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([key], { type: "application/octet-stream" }));
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    },
  };
}
