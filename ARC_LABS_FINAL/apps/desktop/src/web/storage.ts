/** A small store of the browser for what is too large for localStorage: copies of unsaved projects, run summaries. */
const NAME = 'arc-labs';
const TABLE = 'values';

const open = (): Promise<IDBDatabase> =>
  new Promise((done, fail) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error ?? new Error('IndexedDB'));
  });

async function work<T>(mode: IDBTransactionMode, action: (table: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const request = action(database.transaction(TABLE, mode).objectStore(TABLE));
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error ?? new Error('IndexedDB'));
    });
  } finally {
    database.close();
  }
}

export const readValue = <T>(key: string): Promise<T | undefined> => work('readonly', (table) => table.get(key) as IDBRequest<T | undefined>);
export const writeValue = (key: string, value: unknown): Promise<unknown> => work('readwrite', (table) => table.put(value, key));
export const removeValue = (key: string): Promise<unknown> => work('readwrite', (table) => table.delete(key));
export const keysFrom = async (prefix: string): Promise<string[]> => (await work('readonly', (table) => table.getAllKeys())).map(String).filter((key) => key.startsWith(prefix));
