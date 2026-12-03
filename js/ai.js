import { parseBRL } from './money.js';

// shortcut: o apelido "lite" tem a cota grátis mais folgada (~500/dia em dez/2026); se cair, troque aqui.
export const GEMINI_MODEL = 'gemini-flash-lite-latest';

const uid = () => globalThis.crypto.randomUUID();
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T12:00').getTime());

export function buildPrompt(categories, today) {
  return `Você registra finanças pessoais no Brasil. Hoje é ${today}.
Categorias de gasto: ${categories.gastos.join(', ')}.
Categorias de entrada: ${categories.entradas.join(', ')}.
Responda SOMENTE com JSON, em um destes formatos:
1) Gasto ou entrada que já aconteceu:
{"kind":"lancamentos","lancamentos":[{"type":"gasto"|"entrada","amount":número em reais,"category":"uma das categorias","description":"curta","date":"AAAA-MM-DD","items":[{"name":"...","amount":número}]}]}
2) Conta futura ou lembrete de pagamento ("dia 5 vence a fatura", "sexta pagar 200 ao João"):
{"kind":"pagamento","pagamento":{"description":"curta","amount":número em reais,"dueDate":"AAAA-MM-DD","monthly":true se repete todo mês}}
Regras: datas relativas ("ontem", "sexta", "dia 5") viram datas reais a partir de hoje; "dia 5" sem mês é o próximo dia 5.
Use só as categorias listadas; na dúvida, "Outros" (gasto) ou "Extra" (entrada).
Foto de nota fiscal: leia todos os itens, agrupe por categoria e crie UM lançamento por categoria, com "items" e "amount" = soma dos itens; a data é a da nota.
"items" só para nota fiscal.`;
}

export function parseAiResponse(obj, categories, today) {
  if (obj?.kind === 'pagamento') {
    const p = obj.pagamento || {};
    const amount = parseBRL(p.amount);
    if (!amount || !isDate(p.dueDate)) throw new Error('resposta inválida');
    return { kind: 'pagamento', payment: { id: uid(), description: String(p.description || 'Pagamento'), amount, dueDate: p.dueDate, day: Number(p.dueDate.slice(8)), monthly: !!p.monthly } };
  }
  const items = (obj?.lancamentos || []).flatMap(l => {
    const amount = parseBRL(l?.amount);
    if (!amount) return [];
    const type = l.type === 'entrada' ? 'entrada' : 'gasto';
    const list = type === 'entrada' ? categories.entradas : categories.gastos;
    const tx = {
      id: uid(), type, amount,
      category: list.includes(l.category) ? l.category : (type === 'entrada' ? 'Extra' : 'Outros'),
      description: String(l.description || l.category || ''),
      date: isDate(l.date) ? l.date : today,
    };
    const its = (l.items || []).map(i => ({ name: String(i?.name || ''), amount: parseBRL(i?.amount) })).filter(i => i.amount);
    if (its.length) tx.items = its;
    return [tx];
  });
  if (!items.length) throw new Error('resposta inválida');
  return { kind: 'lancamentos', items };
}

export function errorMessage(status) {
  if (status === 'offline') return 'Sem internet. Lance manualmente ou tente de novo.';
  if (status === 429) return 'Limite grátis da IA atingido por agora. Tente mais tarde ou lance manualmente.';
  if (status === 400 || status === 401 || status === 403) return 'A chave da IA não funcionou. Confira em Ajustes.';
  return 'A IA não respondeu. Tente de novo em instantes.';
}

export function readGeminiJson(data) {
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
}

// parts: [{text}] ou [{text}, {inline_data:{mime_type, data}}]. Lança {status} em erro.
export async function askGemini(key, parts) {
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
    });
  } catch { throw { status: 'offline' }; }
  if (!res.ok) throw { status: res.status };
  return readGeminiJson(await res.json());
}
