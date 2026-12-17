import { useState } from "react";
import type { StorageInfo, TopupRequestInfo } from "../../api/chatApi";
import { Modal } from "../../components/Modal";
import { extractApiError } from "../../lib/apiError";

export function StorageDialog({ storage, requests, isLeader, onClose, onRequest, onUnlock, onContactAdmin }: {
  storage: StorageInfo | null;
  requests: TopupRequestInfo[];
  isLeader: boolean;
  onClose: () => void;
  onRequest: (amount: number) => Promise<void>;
  onUnlock: () => Promise<void>;
  onContactAdmin: (amount: number) => void;
}) {
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await action(); }
    catch (err) { setError(extractApiError(err, "Không thực hiện được yêu cầu")); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="Dung lượng nhóm" className="md-storage" onClose={onClose}>
      {!storage ? <p className="md-note">Đang tải…</p> : <>
        <div className={`md-gauge${storage.isLocked ? " danger" : ""}`}>
          <span style={{ width: `${Math.min(100, Math.round(storage.usedBytes / Math.max(1, storage.quotaBytes) * 100))}%` }} />
        </div>
        <div className="md-row md-storage-usage">
          <span>Đã dùng {(storage.usedBytes / 1_073_741_824).toFixed(2)} GB / {(storage.quotaBytes / 1_073_741_824).toFixed(2)} GB</span>
          <span>Gói {storage.plan}</span>
        </div>
        {storage.isLocked && <p className="md-note">Nhóm đang bị khoá vì vượt hạn mức — thu hồi bớt tệp cũ hoặc nạp thêm để mở lại.</p>}
        {isLeader ? <>
          <label className="md-storage-amount" htmlFor="storage-topup-amount">
            <span>Dung lượng yêu cầu thêm</span><output>{amount} GB</output>
          </label>
          <input id="storage-topup-amount" className="md-storage-range" type="range" min={1} max={100} step={1}
            value={amount} disabled={busy} onChange={(e) => setAmount(Number(e.target.value))} aria-valuetext={`${amount} GB`} />
          <div className="md-storage-range-labels" aria-hidden="true"><span>1 GB</span><span>100 GB</span></div>
        </> : <p className="md-note">Chỉ Trưởng nhóm mới xin nạp thêm được dung lượng.</p>}
        {error && <p role="alert" className="md-note" style={{ color: "var(--danger)" }}>{error}</p>}
        <div className="md-actions md-storage-actions">
          {isLeader && <button className="md-btn" disabled={busy} onClick={() => void run(() => onRequest(amount))}>
            {busy ? "Đang xử lý…" : `Xin nạp thêm ${amount} GB`}
          </button>}
          <button className="md-btn md-btn-ghost" disabled={busy} onClick={() => onContactAdmin(amount)}>Nhắn admin</button>
          {isLeader && storage.isLocked && <button className="md-btn md-btn-ghost" disabled={busy} onClick={() => void run(onUnlock)}>Mở khoá</button>}
        </div>
        {requests.length > 0 && <section className="md-storage-history" aria-label="Lịch sử yêu cầu dung lượng">
          <p className="md-note">Yêu cầu đã gửi ({requests.length}):</p>
          <div className="md-storage-history-list" tabIndex={0} role="region" aria-label="Danh sách yêu cầu đã gửi">
            {requests.map((r) => <div key={r.id} className="md-row">
              <span>Nạp {r.amount} GB</span>
              <span className="md-note">{r.status === "pending" ? "Đang chờ Admin duyệt" : r.status === "approved" ? "Đã duyệt" : "Đã từ chối"}</span>
            </div>)}
          </div>
        </section>}
      </>}
    </Modal>
  );
}
