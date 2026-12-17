import { MeetingPopup } from "./MeetingPopup";
import { MiniAppIcon } from "../miniapp/MiniAppIcon";
import { MovieAppIcon } from "../miniapp/MovieAppIcon";

// Popup "Bat dau khoi tao ung dung" - Figma 140:218.
//
// Calli Movie is a catalog entry until its playback core is available.
export function MeetingAppsDialog({
  moDuoc,
  onOpenIptv,
  onClose,
}: {
  // Chu phong luon mo duoc; nguoi thuong chi khi "Cai dat phong" bat muc cho
  // phep thanh vien khoi tao ung dung.
  moDuoc: boolean;
  onOpenIptv: () => void;
  onClose: () => void;
}) {
  return (
    <MeetingPopup title="Bắt đầu khởi tạo ứng dụng" onClose={onClose} width={826}>
      <h3 className="mpop-nhan">Danh sách app</h3>

      <button type="button" className="mpop-app" onClick={onOpenIptv} disabled={!moDuoc}>
        <MiniAppIcon size={68} />
        <span className="mpop-app-chu">
          <b>IPTV</b>
          <em>Cần vào cuộc họp: Phát trực tiếp dịch vụ streamming</em>
        </span>
      </button>

      <button type="button" className="mpop-app mpop-app-coming" disabled>
        <MovieAppIcon size={68} />
        <span className="mpop-app-chu">
          <b>Calli Movie <span className="mpop-app-status">Sắp ra mắt</span></b>
          <em>Xem phim cùng nhau, cần vào cuộc họp</em>
        </span>
      </button>

      {!moDuoc && (
        <p className="mpop-ghi-chu">
          Chủ phòng chưa cho phép thành viên khởi tạo ứng dụng - bật ở Quản lý thành viên → Cài đặt.
        </p>
      )}
    </MeetingPopup>
  );
}
