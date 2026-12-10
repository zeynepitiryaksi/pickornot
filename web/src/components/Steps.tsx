import { Dialpad, Lock, ShieldCheck } from "./icons";

export function Steps() {
  return (
    <ul className="steps">
      <li>
        <span className="step-badge">
          <Dialpad width={18} height={18} />
        </span>
        1. Enter a number
      </li>
      <li>
        <span className="step-badge">
          <Lock width={18} height={18} />
        </span>
        2. Pay into escrow
      </li>
      <li>
        <span className="step-badge">
          <ShieldCheck width={18} height={18} />
        </span>
        3. See the result
      </li>
    </ul>
  );
}
