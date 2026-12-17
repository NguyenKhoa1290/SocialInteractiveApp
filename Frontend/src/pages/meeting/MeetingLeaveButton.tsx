import { useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { extractApiError } from "../../lib/apiError";

export function MeetingLeaveButton({ isHost, onLeave, onEnd }: {
  isHost: boolean;
  onLeave: () => Promise<void>;
  onEnd: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  function close() {
    if (pending.current) return;
    setOpen(false);
    button.current?.focus();
  }
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try { await action(); setOpen(false); }
    catch (err) { setError(extractApiError(err, "Không thực hiện được yêu cầu")); }
    finally { pending.current = false; setBusy(false); }
  }

  return <>
    <button ref={button} type="button" className="mroom-leave" disabled={busy}
      aria-haspopup={isHost ? "dialog" : undefined}
      onClick={() => {
        if (isHost) { setError(null); setOpen(true); }
        else void run(onLeave);
      }}>Rời khỏi</button>
    {open && isHost && <Modal title="Rời cuộc họp?" className="md-meeting-leave" onClose={close} closeOnEscape={!busy}>
      <p className="md-note">Bạn muốn kết thúc cuộc họp cho tất cả mọi người hay chỉ mình rời khỏi?</p>
      {error && <p role="alert" className="md-note" style={{ color: "var(--danger)" }}>{error}</p>}
      <div className="md-meeting-leave-actions">
        <button type="button" className="md-btn md-btn-ghost" disabled={busy} autoFocus onClick={() => void run(onLeave)}>Chỉ mình rời</button>
        <button type="button" className="md-btn md-meeting-end" disabled={busy} onClick={() => void run(onEnd)}>Kết thúc cho cả phòng</button>
      </div>
      {busy && <p className="md-note" role="status">Đang xử lý…</p>}
    </Modal>}
    {!open && error && <p role="alert" className="meet-error">{error}</p>}
  </>;
}
