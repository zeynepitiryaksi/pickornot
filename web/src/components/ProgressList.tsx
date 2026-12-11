import { Check } from "./icons";

interface Props {
  step: "paying" | "looking";
  payingText: string;
  lookingText: string;
  hint: string;
}

/** İki adımlı ilerleme: önce emanete yatırma, sonra sunucu işlemi. */
export function ProgressList({ step, payingText, lookingText, hint }: Props) {
  return (
    <>
      <ol className="progress" aria-live="polite">
        <li className={step === "paying" ? "active" : "done"}>
          <span className="step-icon">{step === "paying" ? <span className="spinner" /> : <Check width={14} height={14} />}</span>
          <span>{payingText}</span>
        </li>
        <li className={step === "looking" ? "active" : "pending"}>
          <span className="step-icon">{step === "looking" ? <span className="spinner" /> : <span className="ring" />}</span>
          <span>{lookingText}</span>
        </li>
      </ol>
      <p className="helper">{hint}</p>
    </>
  );
}
