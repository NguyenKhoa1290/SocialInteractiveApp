import icon from "../../assets/calli/calli-movie-icon.svg";

export function MovieAppIcon({ size = 70 }: { size?: number }) {
  return <img src={icon} width={size} height={size} alt="" aria-hidden="true" draggable={false}
    style={{ flex: "none", display: "block" }} />;
}
