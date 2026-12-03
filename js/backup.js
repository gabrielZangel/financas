export function makeBackup({ transactions, payments, categories }) {
  return JSON.stringify({ app: 'financas', version: 1, exportedAt: new Date().toISOString(), transactions, payments, categories }, null, 1);
}

// Valida tudo ANTES de qualquer dado atual ser apagado.
export function validateBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('Esse arquivo não é um backup válido.'); }
  if (d?.app !== 'financas' || !Array.isArray(d.transactions) || !Array.isArray(d.payments))
    throw new Error('Esse arquivo não é um backup deste app.');
  const okDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const okAmount = n => Number.isInteger(n) && n > 0;
  if (!d.transactions.every(t => t?.id && okAmount(t.amount) && okDate(t.date) && (t.type === 'gasto' || t.type === 'entrada')))
    throw new Error('O backup tem lançamentos com dados inválidos.');
  if (!d.payments.every(p => p?.id && okAmount(p.amount) && okDate(p.dueDate)))
    throw new Error('O backup tem pagamentos com dados inválidos.');
  const c = d.categories;
  const categories = Array.isArray(c?.gastos) && Array.isArray(c?.entradas) ? c : null;
  return { transactions: d.transactions, payments: d.payments, categories };
}
