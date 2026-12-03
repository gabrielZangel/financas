// Dinheiro sempre em centavos inteiros; datas como 'AAAA-MM-DD' locais.

export function parseBRL(v) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    let s = v.replace(/R\$|\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (!/^\d+\.\d{1,2}$/.test(s)) s = s.replace(/\./g, ''); // "1.200" = mil e duzentos; "12.5" = decimal
    n = s === '' ? NaN : Number(s);
  } else return null;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export function formatBRL(cents) {
  const neg = cents < 0, a = Math.abs(cents);
  const int = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return { int: (neg ? '-' : '') + 'R$ ' + int, dec: ',' + String(a % 100).padStart(2, '0') };
}

export const brl = cents => { const f = formatBRL(cents); return f.int + f.dec; };

const pad = n => String(n).padStart(2, '0');
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = date => date.slice(0, 7);

export function monthTotals(txs, month) {
  let entradas = 0, gastos = 0;
  for (const t of txs) if (monthKey(t.date) === month) t.type === 'entrada' ? (entradas += t.amount) : (gastos += t.amount);
  return { entradas, gastos, saldo: entradas - gastos };
}

export function byCategory(txs, month) {
  const sums = new Map();
  for (const t of txs) if (t.type === 'gasto' && monthKey(t.date) === month) sums.set(t.category, (sums.get(t.category) || 0) + t.amount);
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  return [...sums].map(([category, amount]) => ({ category, amount, pct: Math.round(amount * 100 / total) }))
    .sort((a, b) => b.amount - a.amount);
}
