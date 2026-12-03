const pad = n => String(n).padStart(2, '0');
const uid = () => globalThis.crypto.randomUUID();

// day = dia original do pagamento, para não "grudar" no 28 depois de fevereiro.
export function nextMonthDate(date, day) {
  let [y, m] = date.split('-').map(Number);
  if (++m > 12) { m = 1; y++; }
  const last = new Date(y, m, 0).getDate();
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}

export function markPaid(p, today) {
  const tx = { id: uid(), type: 'gasto', amount: p.amount, category: 'Contas', description: p.description, date: today };
  const next = p.monthly ? { ...p, dueDate: nextMonthDate(p.dueDate, p.day) } : null;
  return { tx, next };
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function upcoming(payments, today, days = 7) {
  const limit = addDays(today, days);
  return payments.filter(p => p.dueDate <= limit)
    .map(p => ({ ...p, late: p.dueDate < today }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
