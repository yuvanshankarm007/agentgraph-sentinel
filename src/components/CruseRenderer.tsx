import type { CruseComponent } from '../sentinel/types';

export function ScoreGauge({ score, passed }: { score: number; passed: boolean }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const stroke = passed ? '#10b981' : clamped >= 60 ? '#f59e0b' : '#f43f5e';

  return (
    <svg width="88" height="88" viewBox="0 0 88 88" aria-label={`Conformance score ${score} out of 100`}>
      <circle
        cx="44"
        cy="44"
        r={radius}
        fill="none"
        stroke="rgba(148, 163, 184, 0.16)"
        strokeWidth="7"
      />
      <circle
        cx="44"
        cy="44"
        r={radius}
        fill="none"
        stroke={stroke}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 44 44)"
      />
      <text
        x="44"
        y="42"
        textAnchor="middle"
        fill="#f8fafc"
        fontSize="17"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {score}
      </text>
      <text x="44" y="57" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontWeight="600">
        {passed ? 'PASS' : 'BLOCK'}
      </text>
    </svg>
  );
}

export function CruseRenderer({ components }: { components: CruseComponent[] }) {
  if (components.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {components.map((comp) => {
        if (comp.kind === 'info') {
          return (
            <div key={comp.id} className="cruse-card">
              <div className="cruse-head">
                <span>{comp.title}</span>
                <span className="badge badge-violet">CRUSE · info</span>
              </div>
              <div className="cruse-kv-grid">
                {Object.entries(comp.fields).map(([k, v]) => (
                  <div key={k} className="cruse-kv">
                    <span className="cruse-k">{k}</span>
                    <span className="cruse-v mono">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (comp.kind === 'table') {
          return (
            <div key={comp.id} className="cruse-card">
              <div className="cruse-head">
                <span>{comp.title}</span>
                <span className="badge badge-cyan">CRUSE · table</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {comp.columns.map((col) => (
                        <th key={col}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comp.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className={cIdx < 2 ? 'mono' : undefined}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        const maxVal = Math.max(1, ...comp.values);
        return (
          <div key={comp.id} className="cruse-card">
            <div className="cruse-head">
              <span>{comp.title}</span>
              <span className="badge badge-pass">CRUSE · chart</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {comp.labels.map((label, idx) => {
                const val = comp.values[idx] ?? 0;
                const pct = Math.round((val / maxVal) * 100);
                return (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 120, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {label}
                    </span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.max(4, pct)}%` }} />
                    </div>
                    <span className="mono" style={{ width: 32, textAlign: 'right', fontSize: 11.5 }}>
                      {val}
                    </span>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>{comp.summary}</div>
          </div>
        );
      })}
    </div>
  );
}
