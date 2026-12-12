export type Mode = "check" | "report" | "challenge" | "earnings";

interface Props {
  mode: Mode;
  onChange: (m: Mode) => void;
  disabled?: boolean;
}

export function Tabs({ mode, onChange, disabled }: Props) {
  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      className={`tab${mode === m ? " tab-active" : ""}`}
      disabled={disabled}
      onClick={() => mode !== m && onChange(m)}
    >
      {label}
    </button>
  );
  return (
    <div className="tabs" role="tablist" aria-label="What do you want to do?">
      {tab("check", "Check")}
      {tab("report", "Report")}
      {tab("challenge", "Challenge")}
      {tab("earnings", "Earnings")}
    </div>
  );
}
