import { auditCriteria, auditOrder, indexAudit, matchesAudit, normalizeAudit, restrictAuditDetails } from './audit.js';

const DB_NAME = 'abc_center_audit';
const EVENTS = 'events', DETAILS = 'details';
const RESTORE = 'restore';
const BY_TIME = 'time', BY_BRANCH = 'branch-time';
const MAX_KEY = '\uffff';
export const AUDIT_PAGE_SIZE = 20;

function openArchive() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 3);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(EVENTS)) {
        const events = db.createObjectStore(EVENTS, { keyPath: 'id' });
        events.createIndex(BY_TIME, ['at', 'id']);
        events.createIndex(BY_BRANCH, ['branchId', 'at', 'id']);
        db.createObjectStore(DETAILS);
      }
      if (!db.objectStoreNames.contains(RESTORE)) db.createObjectStore(RESTORE);
      if (event.oldVersion > 0) {
        const events = request.transaction.objectStore(EVENTS), details = request.transaction.objectStore(DETAILS);
        const scan = events.openCursor();
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (!cursor) return;
          const read = details.get(cursor.primaryKey);
          read.onsuccess = () => {
            const entry = normalizeAudit({ ...cursor.value, details: read.result || [] });
            if (entry) cursor.update(indexAudit(entry));
            cursor.continue();
          };
        };
      }
    };
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Hãy đóng tab ABC English cũ để cập nhật kho nhật ký.'));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

async function transaction(stores, mode, run) {
  const db = await openArchive();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Không thể lưu nhật ký.'));
      try { run(tx, (value) => { result = value; }); }
      catch (error) { tx.abort(); reject(error); }
    });
  } finally { db.close(); }
}

function insertEntries(tx, entries, cutoff) {
    const events = tx.objectStore(EVENTS), details = tx.objectStore(DETAILS);
    const seen = new Set();
    for (const item of entries) {
      const entry = normalizeAudit(item);
      if (!entry || seen.has(entry.id) || (cutoff && entry.at < cutoff)) continue;
      seen.add(entry.id);
      const existing = events.getKey(entry.id);
      existing.onsuccess = () => {
        if (existing.result !== undefined) return;
        events.add(indexAudit(entry));
        details.add(entry.details, entry.id);
      };
    }
}

export async function archiveAudit(entries, cutoff = '') {
  if (!entries.length && !cutoff) return;
  await transaction([EVENTS, DETAILS], 'readwrite', (tx) => {
    insertEntries(tx, entries, cutoff);
    if (!cutoff) return;
    const events = tx.objectStore(EVENTS), details = tx.objectStore(DETAILS);
    const expired = events.index(BY_TIME).openKeyCursor(IDBKeyRange.upperBound([cutoff, ''], true));
    expired.onsuccess = () => {
      const cursor = expired.result;
      if (!cursor) return;
      events.delete(cursor.primaryKey);
      details.delete(cursor.primaryKey);
      cursor.continue();
    };
  });
}

export function stageAuditRestore(id, entries) {
  return transaction([RESTORE], 'readwrite', (tx) => { tx.objectStore(RESTORE).put(entries, id); });
}

export function discardAuditRestore(id) {
  return transaction([RESTORE], 'readwrite', (tx) => { tx.objectStore(RESTORE).delete(id); });
}

export function finishAuditRestore(id, cutoff) {
  if (!id) return false;
  return transaction([RESTORE, EVENTS, DETAILS], 'readwrite', (tx, setResult) => {
    const staged = tx.objectStore(RESTORE);
    const req = staged.get(id);
    req.onsuccess = () => {
      if (!req.result) return setResult(false);
      insertEntries(tx, req.result, cutoff);
      staged.delete(id);
      setResult(true);
    };
  });
}

export function readAuditArchive(cutoff) {
  return transaction([EVENTS, DETAILS], 'readonly', (tx, setResult) => {
    const notes = tx.objectStore(DETAILS);
    const range = cutoff ? IDBKeyRange.lowerBound([cutoff, '']) : null;
    const req = tx.objectStore(EVENTS).index(BY_TIME).openCursor(range);
    const rows = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return setResult(rows);
      const { search, ...entry } = cursor.value;
      const details = notes.get(entry.id);
      details.onsuccess = () => {
        rows.push({ ...entry, details: details.result || [] });
        cursor.continue();
      };
    };
  });
}

export function auditExportRows({ user, filters, cutoff, pending }) {
  const criteria = auditCriteria(user, filters, cutoff);
  if (!criteria) return [];
  const prefix = criteria.branch ? [criteria.branch] : [];
  const floor = [...prefix, criteria.start, ''];
  const ceiling = [...prefix, criteria.to || MAX_KEY, ''];
  const range = IDBKeyRange.bound(floor, ceiling, false, true);
  return transaction([EVENTS], 'readonly', (tx, setResult) => {
    const matches = pending.map(normalizeAudit).filter((entry) => entry && matchesAudit(entry, criteria));
    const rows = new Map(matches.map(({ details, ...entry }) => [entry.id, entry]));
    const index = tx.objectStore(EVENTS).index(criteria.branch ? BY_BRANCH : BY_TIME);
    const req = index.openCursor(range, 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return setResult([...rows.values()].sort(auditOrder));
      if (matchesAudit(cursor.value, criteria)) rows.set(cursor.primaryKey, cursor.value);
      cursor.continue();
    };
  });
}

export async function queryAudit({ user, filters, cutoff, pending, before }) {
  const criteria = auditCriteria(user, filters, cutoff);
  if (!criteria) return { rows: [], more: false };
  const prefix = criteria.branch ? [criteria.branch] : [];
  const floor = [...prefix, criteria.start, ''];
  const ceiling = before ? [...prefix, before.at, before.id] : [...prefix, criteria.to || MAX_KEY, ''];
  const pendingRows = pending.map(normalizeAudit).filter((row) => row && matchesAudit(row, criteria, before));
  const pendingIds = new Set(pendingRows.map((row) => row.id));
  let rows = [], unavailable = false;
  try {
    if (indexedDB.cmp(floor, ceiling) >= 0) return { rows: [], more: false };
    rows = await transaction(EVENTS, 'readonly', (tx, setResult) => {
      const index = tx.objectStore(EVENTS).index(criteria.branch ? BY_BRANCH : BY_TIME);
      const request = index.openCursor(IDBKeyRange.bound(floor, ceiling, false, true), 'prev');
      const found = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return setResult(found);
        const row = cursor.value;
        if (!pendingIds.has(row.id) && matchesAudit(row, criteria, before)) found.push(row);
        if (found.length > AUDIT_PAGE_SIZE) setResult(found);
        else cursor.continue();
      };
    });
  } catch { unavailable = true; }
  const combined = [...rows, ...pendingRows].sort(auditOrder);
  return { rows: combined.slice(0, AUDIT_PAGE_SIZE), more: combined.length > AUDIT_PAGE_SIZE, unavailable };
}

export async function readAuditDetails({ id, user, cutoff, pending }) {
  const criteria = auditCriteria(user, {}, cutoff);
  if (!criteria) return null;
  const item = pending.find((entry) => entry.id === id);
  const local = item && normalizeAudit(item);
  if (local) return matchesAudit(local, criteria) ? restrictAuditDetails(local.details, user) : null;
  return transaction([EVENTS, DETAILS], 'readonly', (tx, setResult) => {
    const request = tx.objectStore(EVENTS).get(id);
    request.onsuccess = () => {
      if (!request.result || !matchesAudit(request.result, criteria)) return setResult(null);
      const details = tx.objectStore(DETAILS).get(id);
      details.onsuccess = () => setResult(restrictAuditDetails(details.result || [], user));
    };
  });
}
