import { useState } from "react";
import base from "../Backups.module.css";
import carry from "../Carry.module.css";
import { explain } from "../explain";
import { Sign } from "../Icon";
import { may } from "../me";
import Popup from "../Popup";
import acts from "./Acts.module.css";
import styles from "./Explorer.module.css";
import { useExplorer } from "./state";

const KEY = "explorer-edit-told"; // in this browser
const told = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

// At the top: whether what lies outside of the stores can be changed too. The first time it says what that brings.
export function EditCheck() {
  const { edit, setEdit } = useExplorer(), [asks, setAsks] = useState(false), close = () => setAsks(false);
  const turn = (at: HTMLElement) => { if (edit) setEdit(false); else if (!may("admin")) explain(at, "관리자만 켤 수 있음"); else if (told()) setEdit(true); else setAsks(true); };
  const begin = () => { try { localStorage.setItem(KEY, "1"); } catch { /* it says so again */ } setEdit(true); close(); };
  return (
    <>
      <label className={styles.edit} data-on={edit || undefined}><input type="checkbox" checked={edit} onChange={(e) => turn(e.currentTarget.parentElement!)} /><span>저장소 아닌 폴더 편집</span></label>
      {asks && <Popup title="저장소 아닌 폴더 편집" sign="folder" onClose={close}>
        <div className={`${carry.carry} ${acts.put}`}>
          <ul className={acts.told}>
            <li><b>가능해지는 것</b><span>저장소가 아닌 폴더에서도 모든 파일과 폴더의 이동, 복사, 이름 바꾸기, 삭제</span></li>
            <li><b>끌어다 넣기</b><span>바탕 화면이나 윈도우 탐색기의 파일과 폴더를 PC 폴더와 구글 드라이브에 넣기</span></li>
            <li><b>삭제한 파일</b><span>윈도우 휴지통으로 이동. 휴지통을 쓸 수 없는 곳이면 삭제 전에 &quot;되돌릴 수 없음&quot; 표시</span></li>
            <li><b>계속 막는 곳</b><span>시스템과 프로그램 폴더, 드라이브 맨 위, 백업 대시보드 폴더, 백업 카드의 원본, 중간 저장 폴더</span></li>
          </ul>
          <footer><button type="button" data-first className={base.primary} onClick={begin}>켜기</button><button type="button" onClick={close}>취소</button></footer>
        </div>
      </Popup>}
    </>
  );
}

// Below it, until it is closed. Turned off and on again it is there again.
function Edits() {
  const [closed, setClosed] = useState(false);
  return !closed && (
    <div className={styles.editing}>
      <p role="status">저장소 아닌 폴더도 편집 중. 이동, 복사, 이름 바꾸기, 삭제가 실제 파일에 적용됨</p>
      <button type="button" aria-label="닫기" title="닫기" onClick={() => setClosed(true)}><Sign of="close" /></button>
    </div>
  );
}
export const Editing = () => useExplorer().edit && <Edits />;
