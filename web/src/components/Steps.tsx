import { Dialpad, Lock, ShieldCheck } from "./icons";
import type { Mode } from "./Tabs";

const TEXT: Record<Exclude<Mode, "earnings">, [string, string, string]> = {
  check: ["1. Enter a number", "2. Pay into escrow", "3. See the result"],
  report: ["1. Enter a number", "2. Lock a deposit", "3. Earn from lookups"],
  challenge: ["1. Enter the number", "2. Lock a deposit", "3. The referee decides"],
};

export function Steps({ mode = "check" }: { mode?: Exclude<Mode, "earnings"> }) {
  const [a, b, c] = TEXT[mode];
  return (
    <ul className="steps">
      <li>
        <span className="step-badge">
          <Dialpad width={18} height={18} />
        </span>
        {a}
      </li>
      <li>
        <span className="step-badge">
          <Lock width={18} height={18} />
        </span>
        {b}
      </li>
      <li>
        <span className="step-badge">
          <ShieldCheck width={18} height={18} />
        </span>
        {c}
      </li>
    </ul>
  );
}
