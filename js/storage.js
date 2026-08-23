// open-screenshooter — IndexedDB wrapper (Stage 1)
// Persists finished screenshots. ESM module imported by capture.js.

const DB_NAME = "osdb";
const STORE = "screenshots";
// Frames + meta for an in-progress capture. Lives in IndexedDB (not
// chrome.storage.session) because session storage enforces a ~10 MB byte
// quota that full-viewport PNG frames blow through on any tall page.
// IndexedDB has effectively unlimited capacity and also survives SW restarts.
const FRAME_STORE = "captureFrames";

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(FRAME_STORE)) {
        // Out-of-line keys: `${sessionId}:frame:${i}` and `${sessionId}:meta`.
        db.createObjectStore(FRAME_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function addScreenshot(screenshot) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const req = tx.objectStore(STORE).add(screenshot);
  const id = await reqToPromise(req);
  await txDone(tx);
  return id;
}

export async function putScreenshot(screenshot) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(screenshot);
  await txDone(tx);
}

export async function getScreenshot(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  return reqToPromise(tx.objectStore(STORE).get(id));
}

export async function listScreenshots() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const all = await reqToPromise(tx.objectStore(STORE).getAll());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteScreenshot(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
}

export async function clearScreenshots() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).clear();
  await txDone(tx);
}

function frameKey(sessionId, index) {
  return `${sessionId}:frame:${index}`;
}

export async function putCaptureFrame(sessionId, frame) {
  const db = await openDb();
  const tx = db.transaction(FRAME_STORE, "readwrite");
  tx.objectStore(FRAME_STORE).put(frame, frameKey(sessionId, frame.index));
  await txDone(tx);
}

export async function putCaptureMeta(sessionId, meta) {
  const db = await openDb();
  const tx = db.transaction(FRAME_STORE, "readwrite");
  tx.objectStore(FRAME_STORE).put(meta, `${sessionId}:meta`);
  await txDone(tx);
}

export async function getCaptureMeta(sessionId) {
  const db = await openDb();
  const tx = db.transaction(FRAME_STORE, "readonly");
  return reqToPromise(tx.objectStore(FRAME_STORE).get(`${sessionId}:meta`));
}

// Issue every get synchronously inside one transaction (no await between
// requests) so the transaction stays alive; awaiting Promise.all after.
export async function getCaptureFrames(sessionId, frameCount) {
  const db = await openDb();
  const tx = db.transaction(FRAME_STORE, "readonly");
  const store = tx.objectStore(FRAME_STORE);
  const gets = [];
  for (let i = 0; i < frameCount; i++) {
    gets.push(reqToPromise(store.get(frameKey(sessionId, i))));
  }
  const results = await Promise.all(gets);
  await txDone(tx);
  const validFrames = results.filter(Boolean);
  if (validFrames.length !== frameCount) {
    throw new Error(`Oczekiwano ${frameCount} klatek, ale odczytano ${validFrames.length}. Zrzut może być uszkodzony.`);
  }
  return validFrames.sort((a, b) => a.index - b.index);
}

export async function clearCapture(sessionId) {
  const db = await openDb();
  const tx = db.transaction(FRAME_STORE, "readwrite");
  const store = tx.objectStore(FRAME_STORE);
  const prefix = `${sessionId}:`;
  const range = IDBKeyRange.bound(prefix, prefix + "\uffff");
  await new Promise((resolve, reject) => {
    const req = store.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(); return; }
      cursor.delete();
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
  await txDone(tx);
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}