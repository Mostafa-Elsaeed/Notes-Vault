// While recording, every few seconds of sound are put aside in the browser's database. A closed tab, an empty battery or a
// failed upload then loses next to nothing.

export interface Backup {
  id: string;
  vaultId: string;
  type: string;
  startedAt: number;
  /** Milliseconds recorded so far. */
  length: number;
}

// The page that has a recording holds a lock on it. The browser frees it when the page is gone, however that happened.
const lockName = (id: string) => `notesvault-voice-${id}`;
const held = new Map<string, () => void>();

export function holdBackup(id: string) {
  void navigator.locks?.request(lockName(id), () => new Promise<void>((release) => held.set(id, release)));
}

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("notesvault-voice", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("recordings", { keyPath: "id" });
      request.result.createObjectStore("sound", { autoIncrement: true }).createIndex("recording", "recording");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (recordings: IDBObjectStore, sound: IDBObjectStore) => IDBRequest<T> | void) {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction(["recordings", "sound"], mode);
      const request = work(transaction.objectStore("recordings"), transaction.objectStore("sound"));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const saveBackup = (backup: Backup, data: ArrayBuffer) =>
  run("readwrite", (recordings, sound) => {
    recordings.put(backup);
    sound.add({ recording: backup.id, data });
  });

export async function removeBackup(id: string) {
  await run("readwrite", (recordings, sound) => {
    recordings.delete(id);
    const cursor = sound.index("recording").openCursor(IDBKeyRange.only(id));
    cursor.onsuccess = () => {
      cursor.result?.delete();
      cursor.result?.continue();
    };
  });
  held.get(id)?.();
  held.delete(id);
}

/** Recordings of pages that were closed before they were saved. */
export async function findBackups(vaultId: string): Promise<Backup[]> {
  const all = (await run<Backup[]>("readonly", (recordings) => recordings.getAll())) ?? [];
  const locks = new Set((await navigator.locks?.query())?.held?.map((l) => l.name));
  return all.filter((b) => b.vaultId === vaultId && !locks.has(lockName(b.id)));
}

export async function readBackup(backup: Backup): Promise<Blob> {
  const parts = await run<{ data: ArrayBuffer }[]>("readonly", (_, sound) => sound.index("recording").getAll(IDBKeyRange.only(backup.id)));
  return new Blob((parts ?? []).map((p) => p.data), { type: backup.type });
}
