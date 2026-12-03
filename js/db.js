// IndexedDB: stores transactions, payments (keyPath id) e settings (keyPath key).
let dbp;
function open() {
  return dbp ??= new Promise((ok, fail) => {
    const r = indexedDB.open('financas', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('transactions', { keyPath: 'id' });
      r.result.createObjectStore('payments', { keyPath: 'id' });
      r.result.createObjectStore('settings', { keyPath: 'key' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(stores, mode);
    const out = fn(tx);
    tx.oncomplete = () => ok(out instanceof IDBRequest ? out.result : undefined);
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
}

export const getAll = store => run(store, 'readonly', tx => tx.objectStore(store).getAll());
export const put = (store, obj) => run(store, 'readwrite', tx => { tx.objectStore(store).put(obj); });
export const del = (store, id) => run(store, 'readwrite', tx => { tx.objectStore(store).delete(id); });
export const getSetting = async key => (await run('settings', 'readonly', tx => tx.objectStore('settings').get(key)))?.value;
export const setSetting = (key, value) => put('settings', { key, value });

// Uma transação só: se algo falhar, nada é apagado.
export function replaceAll({ transactions, payments, categories }) {
  return run(['transactions', 'payments', 'settings'], 'readwrite', tx => {
    const t = tx.objectStore('transactions'), p = tx.objectStore('payments');
    t.clear(); p.clear();
    transactions.forEach(x => t.put(x));
    payments.forEach(x => p.put(x));
    if (categories) tx.objectStore('settings').put({ key: 'categories', value: categories });
  });
}
