import type { ReactNode } from "react";
import { fileLink, openExplorer, type Sought } from "./explorer/link";
import { Sign } from "./Icon";

// The ways from the dashboard into the backup file explorer, which opens in a window of its own.
const NEW = { target: "_blank", rel: "noopener", draggable: false } as const, LOOK = "파일 탐색기에서 보기";
export const ExplorerButton = ({ className }: { className?: string }) => <button type="button" className={className} title="새 창으로 열림" onClick={() => openExplorer()}><Sign of="folder" /><span>파일 탐색기</span></button>;
// To a backup file, or without a name to the folder of the card in that store.
export const ExploreAt = ({ children, className, to }: { children: ReactNode; className?: string; to: Sought }) => <a {...NEW} className={className} href={fileLink(to)} title={LOOK}>{children}</a>;
export const ExploreFile = ({ to }: { to: Sought }) => <a {...NEW} href={fileLink(to)}><Sign of="folder" />{LOOK}</a>;
export const ExploreStore = ({ className, to }: { className?: string; to: Sought }) => <a {...NEW} className={className} href={fileLink(to)} aria-label="파일 탐색기 열기" title={LOOK}><Sign of="folder" /><span>파일 탐색기 열기</span></a>;
