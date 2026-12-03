"use client";
// Barra de coleções do topo das listas (Desenvolvimento, Variantes…): "Todas"
// ou várias coleções marcadas ao mesmo tempo.
export default function ColecaoPills({ colecoes, ativas, onChange }: { colecoes: string[]; ativas: string[]; onChange: (v: string[]) => void }) {
  if (!colecoes.length) return null;
  const alternar = (col: string) => onChange(ativas.includes(col) ? ativas.filter(c => c !== col) : [...ativas, col]);
  return (
    <div className="flex items-center gap-2 mb-4 flex-wrap">
      <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--label-tertiary)] mr-1">Coleção</span>
      <button
        onClick={() => onChange([])}
        className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-all border ${ativas.length === 0 ? "bg-[var(--label-primary)] text-[var(--bg-primary)] border-[var(--label-primary)]" : "bg-transparent text-[var(--label-secondary)] border-[var(--separator)] hover:border-[var(--label-tertiary)]"}`}
      >
        Todas
      </button>
      {colecoes.map(col => (
        <button
          key={col}
          onClick={() => alternar(col)}
          className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-all border ${ativas.includes(col) ? "bg-[var(--system-blue)] text-white border-[var(--system-blue)]" : "bg-transparent text-[var(--label-secondary)] border-[var(--separator)] hover:border-[var(--system-blue)] hover:text-[var(--system-blue)]"}`}
        >
          {col}
        </button>
      ))}
    </div>
  );
}
