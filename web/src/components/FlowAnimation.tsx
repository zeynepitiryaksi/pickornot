const CAPTIONS = [
  "You pay the lookup fee into escrow",
  "The server receives the number. The chain never does",
  "Only a secret-key hash goes to the contract",
  "Report found: 80% to the reporter, 20% to the platform",
  "No record: your fee comes back",
] as const;

/** Looping, CSS-only explainer of one lookup. Static captions under reduced motion. */
export function FlowAnimation() {
  return (
    <section className="flow" aria-label="How a lookup works">
      <p className="flow-title">How a lookup works</p>
      <svg className="flow-svg" viewBox="0 0 540 204" role="img" aria-label="Animation: you pay into escrow, the server hashes the number, the contract pays out or refunds">
        <g className="flow-lines" fill="none" strokeWidth="2" strokeLinecap="round">
          <path d="M100 80H240" />
          <path d="M300 80H440" />
          <path d="M70 50Q270 -20 470 50" />
        </g>

        {/* nodes */}
        <g className="flow-node">
          <circle cx="70" cy="80" r="30" />
          <rect x="56" y="68" width="28" height="22" rx="5" className="flow-glyph" />
          <circle cx="78" cy="79" r="2.4" className="flow-glyph-fill" />
          <text x="70" y="146">You</text>
        </g>
        <g className="flow-node">
          <circle cx="270" cy="80" r="30" />
          <rect x="256" y="66" width="28" height="11" rx="3" className="flow-glyph" />
          <rect x="256" y="80" width="28" height="11" rx="3" className="flow-glyph" />
          <circle cx="261" cy="71.5" r="1.6" className="flow-glyph-fill" />
          <circle cx="261" cy="85.5" r="1.6" className="flow-glyph-fill" />
          <text x="270" y="146">Server</text>
        </g>
        <g className="flow-node flow-node-contract">
          <circle cx="470" cy="80" r="30" />
          <path d="M470 63l-13 5v9c0 8 5.5 14 13 17 7.5-3 13-9 13-17v-9z" className="flow-glyph" />
          <text x="470" y="146">Contract</text>
        </g>

        {/* labels that appear in sync */}
        <text className="flow-note flow-note-hash" x="270" y="170">HMAC(secret, number)</text>
        <text className="flow-note flow-note-escrow" x="470" y="170">fee held in escrow</text>
        <text className="flow-note flow-note-paid" x="470" y="170">80% reporter · 20% platform</text>
        <text className="flow-note flow-note-refund" x="470" y="170">fee refunded</text>

        {/* moving packets */}
        <g className="flow-pk flow-coin"><circle r="9" /><text y="3.4">XLM</text></g>
        <g className="flow-pk flow-num"><rect x="-13" y="-8" width="26" height="16" rx="5" /><text y="3.2">+90</text></g>
        <g className="flow-pk flow-key"><circle r="8" /><text y="3.2">#</text></g>
        <g className="flow-pk flow-found"><circle r="9" /><path d="M-4 0l3 3 5-6" /></g>
        <g className="flow-pk flow-refund"><circle r="9" /><text y="3.4">XLM</text></g>
      </svg>
      <div className="flow-captions" aria-live="off">
        {CAPTIONS.map((c, i) => (
          <p key={c} className={`flow-caption flow-caption-${i + 1}`}>
            {c}
          </p>
        ))}
      </div>
    </section>
  );
}
