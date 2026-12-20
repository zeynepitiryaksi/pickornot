import { Check, Lock, ShieldCheck } from "./icons";

const ITEMS = [
  { icon: Lock, text: "Numbers never touch the chain" },
  { icon: Check, text: "Money back when there's no record" },
  { icon: ShieldCheck, text: "Wrong labels can be challenged" },
] as const;

export function TrustChips() {
  return (
    <ul className="trust" aria-label="Why you can trust it">
      {ITEMS.map(({ icon: Icon, text }) => (
        <li key={text}>
          <Icon width={16} height={16} />
          {text}
        </li>
      ))}
    </ul>
  );
}
