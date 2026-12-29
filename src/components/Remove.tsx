import Popup from "./Popup";
import styles from "./Backups.module.css";

// Asks once before an entry goes to the trash, from where it can come back.
export default function Remove({ name, onClose, onRemove }: { name: string; onClose: () => void; onRemove: () => void }) {
  return (
    <Popup title={`"${name}" 백업을 삭제하시겠습니까?`} sign="remove" danger onClose={onClose}>
        <p>휴지통으로 옮깁니다. 저장된 백업 파일은 그대로입니다.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.danger} onClick={onRemove}>예</button>
          <button type="button" onClick={onClose} autoFocus>아니요</button>
        </div>
    </Popup>
  );
}
