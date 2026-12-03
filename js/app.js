import { parseBRL, formatBRL, brl, todayStr, monthKey, monthTotals, byCategory } from './money.js';
import { markPaid, upcoming } from './schedule.js';
import { toIcs } from './ics.js';
import { buildPrompt, parseAiResponse, errorMessage, askGemini } from './ai.js';
import * as db from './db.js';
import { makeBackup, validateBackup } from './backup.js';

{
const DEFAULT_CATS = {
  gastos: ['Alimentação', 'Mercado', 'Transporte', 'Moradia', 'Contas', 'Saúde', 'Lazer', 'Compras', 'Outros'],
  entradas: ['Salário', 'Extra'],
};
const ICONS = { 'Alimentação': 'i-food', Mercado: 'i-cart', Transporte: 'i-car', Moradia: 'i-house', Contas: 'i-bolt', 'Saúde': 'i-health', Lazer: 'i-fun', Compras: 'i-bag', 'Salário': 'i-money', Extra: 'i-money' };
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const S = { txs: [], pays: [], cats: DEFAULT_CATS, month: monthKey(todayStr()), sel: null };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const big = c => { const f = formatBRL(c); return `${esc(f.int)}<small>${esc(f.dec)}</small>`; };
const val = c => { const f = formatBRL(c); return `${esc(f.int.replace('R$ ', ''))}<small>${esc(f.dec)}</small>`; };
const icon = name => `<span class="ic"><svg><use href="#${name}"/></svg></span>`;
const dateObj = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd); };
function fmtDay(d) {
  const x = dateObj(d), lbl = `${String(x.getDate()).padStart(2, '0')} ${MONTHS[x.getMonth()].slice(0, 3)}`;
  return d === todayStr() ? `Hoje, ${lbl}` : `${WD[x.getDay()]} ${lbl}`;
}
const row = (id, ic, name, sub, cents, cls = '', vcls = '') =>
  `<button class="row ${cls}" data-id="${esc(id)}">${icon(ic)}<span class="txt"><span class="n">${esc(name)}</span><span class="d">${esc(sub)}</span></span><span class="v ${vcls}">${val(cents)}</span></button>`;

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 3000);
}

// ---------- folha inferior ----------
function openSheet(title, body, actions) {
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = body;
  const box = $('sheet-actions'); box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = 'btn ' + a.cls; b.textContent = a.label; b.type = 'button';
    b.onclick = async () => { if ((await a.fn()) !== false) $('sheet').close(); };
    box.append(b);
  }
  $('sheet').showModal();
}
const opts = (list, sel) => list.map(c => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('');
const field = (label, html) => `<label class="field"><span>${label}</span>${html}</label>`;
const amountStr = c => c ? (c / 100).toFixed(2).replace('.', ',') : '';

// ---------- confirmação de lançamentos (voz, foto, manual, edição) ----------
function showConfirm(items, heard = '', existing = false) {
  const body = (heard ? `<p class="heard"><em>Você disse</em>“${esc(heard)}”</p>` : '') +
    (items.length === 1 && items[0].amount ? `<div class="big">${big(items[0].amount)}</div>` : '') +
    items.map((t, i) => `<fieldset class="item" data-i="${i}">
      ${field('Tipo', `<select name="type"><option value="gasto"${t.type !== 'entrada' ? ' selected' : ''}>Gasto</option><option value="entrada"${t.type === 'entrada' ? ' selected' : ''}>Entrada</option></select>`)}
      ${field('Valor (R$)', `<input name="amount" inputmode="decimal" value="${esc(amountStr(t.amount))}" placeholder="0,00">`)}
      ${field('Categoria', `<select name="category">${opts(t.type === 'entrada' ? S.cats.entradas : S.cats.gastos, t.category)}</select>`)}
      ${field('Descrição', `<input name="description" value="${esc(t.description)}">`)}
      ${field('Data', `<input name="date" type="date" value="${esc(t.date)}">`)}
      ${t.items?.length ? `<ul class="items">${t.items.map(x => `<li><span>${esc(x.name)}</span><span>${esc(brl(x.amount))}</span></li>`).join('')}</ul>` : ''}
    </fieldset>`).join('');
  const actions = [{ label: items.length > 1 ? `Salvar ${items.length}` : 'Salvar', cls: 'dk', fn: async () => {
    const out = [];
    for (const fs of $('sheet-body').querySelectorAll('fieldset.item')) {
      const f = n => fs.querySelector(`[name=${n}]`).value;
      const amount = parseBRL(f('amount'));
      if (!amount) { toast('Confira o valor.'); fs.querySelector('[name=amount]').focus(); return false; }
      out.push({ ...items[fs.dataset.i], type: f('type'), amount, category: f('category'), description: f('description').trim() || f('category'), date: f('date') || todayStr() });
    }
    for (const t of out) await db.put('transactions', t);
    await reload(); toast(out.length > 1 ? `${out.length} lançamentos salvos` : 'Lançamento salvo');
  } }];
  if (existing) actions.push({ label: 'Excluir', cls: 'danger', fn: async () => {
    if (!confirm('Excluir este lançamento?')) return false;
    await db.del('transactions', items[0].id); await reload(); toast('Excluído');
  } });
  actions.push({ label: existing ? 'Cancelar' : 'Descartar', cls: 'lt', fn: () => {} });
  openSheet(existing ? 'Editar lançamento' : 'Confirme o lançamento', body, actions);
  // trocar o tipo troca a lista de categorias
  $('sheet-body').querySelectorAll('[name=type]').forEach(sel => sel.onchange = () => {
    sel.closest('fieldset').querySelector('[name=category]').innerHTML = opts(sel.value === 'entrada' ? S.cats.entradas : S.cats.gastos);
  });
}
const blank = (description = '') => ({ id: crypto.randomUUID(), type: 'gasto', amount: 0, category: 'Outros', description, date: todayStr() });

// ---------- pagamentos ----------
function payForm(p, heard = '') {
  const isNew = !S.pays.some(x => x.id === p.id);
  const body = (heard ? `<p class="heard"><em>Você disse</em>“${esc(heard)}”</p>` : '') +
    field('Descrição', `<input id="pf-desc" value="${esc(p.description)}" placeholder="Fatura do cartão">`) +
    field('Valor (R$)', `<input id="pf-amount" inputmode="decimal" value="${esc(amountStr(p.amount))}" placeholder="0,00">`) +
    field('Vencimento', `<input id="pf-date" type="date" value="${esc(p.dueDate)}">`) +
    `<label class="check"><input id="pf-monthly" type="checkbox"${p.monthly ? ' checked' : ''}> Repetir todo mês</label>`;
  openSheet(isNew ? 'Novo pagamento' : 'Editar pagamento', body, [
    { label: 'Salvar', cls: 'dk', fn: async () => {
      const amount = parseBRL($('pf-amount').value), dueDate = $('pf-date').value, description = $('pf-desc').value.trim();
      if (!description || !amount || !dueDate) { toast('Preencha descrição, valor e data.'); return false; }
      await db.put('payments', { ...p, description, amount, dueDate, day: Number(dueDate.slice(8)), monthly: $('pf-monthly').checked });
      await reload(); toast('Pagamento agendado');
    } },
    { label: 'Cancelar', cls: 'lt', fn: () => {} },
  ]);
}

async function pay(p) {
  const { tx, next } = markPaid(p, todayStr());
  await db.put('transactions', tx);
  next ? await db.put('payments', next) : await db.del('payments', p.id);
  await reload(); toast(next ? `Pago. Próximo: ${fmtDay(next.dueDate)}` : 'Pago e lançado');
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- telas ----------
function renderInicio() {
  const [y, m] = S.month.split('-').map(Number);
  $('month-label').textContent = `Saldo de ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`;
  const tot = monthTotals(S.txs, S.month);
  $('balance').innerHTML = big(tot.saldo);
  $('in-total').textContent = brl(tot.entradas);
  $('out-total').textContent = brl(tot.gastos);

  const cats = byCategory(S.txs, S.month), max = cats[0]?.amount || 1;
  if (!cats.some(c => c.category === S.sel)) S.sel = cats[0]?.category ?? null;
  $('cat-bars').innerHTML = cats.map(c => `<button class="bar${c.category === S.sel ? ' on' : ''}" style="--h:${Math.max(12, Math.round(c.amount * 100 / max))}%" data-cat="${esc(c.category)}"><span class="pct">${c.pct}%</span><span class="bar-label">${esc(c.category)}</span></button>`).join('');
  const sel = cats.find(c => c.category === S.sel);
  $('cat-bars').hidden = !cats.length;
  $('cat-detail').textContent = sel ? `${sel.category}: ${brl(sel.amount)}` : 'Sem gastos neste mês.';

  const up = upcoming(S.pays, todayStr());
  $('upcoming').innerHTML = up.length ? up.map(p =>
    row(p.id, 'i-card', p.description, (p.late ? 'Atrasado · ' : 'Próx. ') + fmtDay(p.dueDate), p.amount, p.late ? 'late' : '')).join('')
    : '<p class="empty">Nada vencendo nos próximos 7 dias.</p>';

  const list = S.txs.filter(t => monthKey(t.date) === S.month).sort((a, b) => b.date.localeCompare(a.date));
  $('tx-list').innerHTML = list.map(t => row(t.id, ICONS[t.category] || 'i-dots', t.description, `${t.category} · ${fmtDay(t.date)}`, t.amount, '', t.type === 'entrada' ? 'pos' : 'neg')).join('');
  $('empty-month').hidden = list.length > 0;
}

function renderCalendario() {
  const today = todayStr();
  const list = [...S.pays].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  $('pay-list').innerHTML = list.map(p => {
    const late = p.dueDate < today;
    return row(p.id, 'i-card', p.description, `${late ? 'Atrasado · ' : ''}${fmtDay(p.dueDate)}${p.monthly ? ' · todo mês' : ''}`, p.amount, late ? 'late' : '') +
      `<div class="row-actions" data-id="${esc(p.id)}"><button class="btn dk" data-act="paid">Paguei</button><button class="btn lt" data-act="ics">Adicionar à agenda</button><button class="btn danger" data-act="del">Excluir</button></div>`;
  }).join('');
  $('pay-empty').hidden = list.length > 0;
}

function renderAjustes() {
  $('key-status').textContent = S.key ? 'Chave salva' : 'Sem chave';
  const used = new Set(S.txs.map(t => t.category));
  const chips = (list, type) => list.map(c => `<span class="chip">${esc(c)} <button class="x" data-type="${type}" data-cat="${esc(c)}" aria-label="Remover ${esc(c)}"${used.has(c) ? ' disabled title="Tem lançamentos"' : ''}>×</button></span>`).join('');
  $('cat-gastos').innerHTML = chips(S.cats.gastos, 'gastos');
  $('cat-entradas').innerHTML = chips(S.cats.entradas, 'entradas');
}

function render() {
  const route = ['inicio', 'calendario', 'ajustes'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'view-' + route);
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + route));
  ({ inicio: renderInicio, calendario: renderCalendario, ajustes: renderAjustes })[route]();
}

async function reload() {
  [S.txs, S.pays, S.cats, S.key] = await Promise.all([db.getAll('transactions'), db.getAll('payments'), db.getSetting('categories'), db.getSetting('geminiKey')]);
  S.cats ||= DEFAULT_CATS;
  S.sel = null; // após salvar, destaca a maior categoria
  render();
}

// ---------- IA: voz e foto ----------
async function aiFlow(extraParts, heard = '') {
  if (!S.key) { toast('Cole a chave da IA em Ajustes primeiro.'); location.hash = '#ajustes'; return; }
  if (!navigator.onLine) { toast(errorMessage('offline')); return showConfirm([blank(heard)], heard); }
  $('busy').hidden = false;
  try {
    const res = parseAiResponse(await askGemini(S.key, [{ text: buildPrompt(S.cats, todayStr()) }, ...extraParts]), S.cats, todayStr());
    res.kind === 'pagamento' ? payForm(res.payment, heard) : showConfirm(res.items, heard);
  } catch (e) {
    toast(e?.status ? errorMessage(e.status) : 'Não entendi. Confira os dados.');
    showConfirm([blank(heard)], heard);
  } finally { $('busy').hidden = true; }
}

function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Este navegador não reconhece voz. Lance manualmente.'); return showConfirm([blank()]); }
  const r = new SR(); r.lang = 'pt-BR'; r.interimResults = false; r.maxAlternatives = 1;
  let said = '';
  r.onresult = e => { said = e.results[0][0].transcript; };
  r.onerror = e => { if (e.error === 'not-allowed') toast('Permita o microfone para lançar por voz.'); };
  r.onend = () => { $('listening').hidden = true; if (said) aiFlow([{ text: 'Frase: ' + said }], said); };
  $('btn-stop').onclick = () => r.stop();
  $('listening').hidden = false; r.start();
}

async function readPhoto(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const data = c.toDataURL('image/jpeg', 0.8).split(',')[1];
  return aiFlow([{ text: 'Foto de nota fiscal anexada.' }, { inline_data: { mime_type: 'image/jpeg', data } }]);
}

// ---------- eventos ----------
function shiftMonth(n) {
  const [y, m] = S.month.split('-').map(Number), d = new Date(y, m - 1 + n, 1);
  S.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render();
}
$('month-prev').onclick = () => shiftMonth(-1);
$('month-next').onclick = () => shiftMonth(1);
$('cat-bars').onclick = e => { const b = e.target.closest('.bar'); if (b) { S.sel = b.dataset.cat; render(); } };
$('tx-list').onclick = e => { const r = e.target.closest('.row'); const t = r && S.txs.find(x => x.id === r.dataset.id); if (t) showConfirm([t], '', true); };
$('upcoming').onclick = e => { if (e.target.closest('.row')) location.hash = '#calendario'; };
$('btn-add').onclick = () => showConfirm([blank()]);
$('btn-voice').onclick = listen;
$('btn-photo').onclick = () => $('photo-input').click();
$('photo-input').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readPhoto(f).catch(() => toast('Não consegui abrir a foto.')); };

$('btn-add-pay').onclick = () => payForm({ id: crypto.randomUUID(), description: '', amount: 0, dueDate: todayStr(), day: 0, monthly: false });
$('pay-list').onclick = e => {
  const el = e.target.closest('[data-id]'); const p = el && S.pays.find(x => x.id === el.dataset.id);
  if (!p) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'paid') pay(p);
  else if (act === 'ics') download(`${p.description || 'pagamento'}.ics`, toIcs(p), 'text/calendar');
  else if (act === 'del') { if (confirm(`Excluir "${p.description}"?`)) db.del('payments', p.id).then(reload); }
  else if (el.classList.contains('row')) payForm(p);
};

$('btn-save-key').onclick = async () => {
  const k = $('key-input').value.trim();
  if (!k) return toast('Cole a chave primeiro.');
  await db.setSetting('geminiKey', k); $('key-input').value = ''; await reload(); toast('Chave salva');
};
$('btn-add-cat').onclick = async () => {
  const name = $('new-cat-name').value.trim(), type = $('new-cat-type').value === 'entrada' ? 'entradas' : 'gastos';
  if (!name) return;
  if (S.cats.gastos.includes(name) || S.cats.entradas.includes(name)) return toast('Essa categoria já existe.');
  await db.setSetting('categories', { ...S.cats, [type]: [...S.cats[type], name] });
  $('new-cat-name').value = ''; await reload();
};
const catClick = async e => {
  const b = e.target.closest('.x'); if (!b || b.disabled) return;
  const { type, cat } = b.dataset;
  await db.setSetting('categories', { ...S.cats, [type]: S.cats[type].filter(c => c !== cat) }); await reload();
};
$('cat-gastos').onclick = catClick;
$('cat-entradas').onclick = catClick;
$('btn-export').onclick = () => download(`financas-backup-${todayStr()}.json`, makeBackup({ transactions: S.txs, payments: S.pays, categories: S.cats }), 'application/json');
$('import-input').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = validateBackup(await f.text());
    if (!confirm(`Importar ${data.transactions.length} lançamentos e ${data.payments.length} pagamentos? Isso substitui os dados atuais.`)) return;
    await db.replaceAll(data); await reload(); toast('Backup importado');
  } catch (err) { toast(err.message); }
};

window.addEventListener('hashchange', render);
reload().catch(() => toast('Não consegui abrir os dados deste aparelho.'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
