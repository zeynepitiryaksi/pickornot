import { Moon, Sun } from "./icons";

interface Props {
  theme: "light" | "dark";
  onToggleTheme: () => void;
}

export function Footer({ theme, onToggleTheme }: Props) {
  return (
    <footer className="footer">
      <span>Testnet demo. Numbers are never stored.</span>
      <button
        type="button"
        className="icon-btn"
        onClick={onToggleTheme}
        aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        title={theme === "dark" ? "Light theme" : "Dark theme"}
      >
        {theme === "dark" ? <Sun width={16} height={16} /> : <Moon width={16} height={16} />}
      </button>
    </footer>
  );
}
