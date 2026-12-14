/* =========================================================
   Masroufi — Automatic IndexedDB Snapshots & Off-Device Backup
   Strict ES5 Vanilla JS; degrades gracefully if IDB unavailable
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi = root.Masroufi || {};

  var DB_NAME = 'masroufi-db';
  var DB_VERSION = 1;
  var STORE_NAME = 'snapshots';
  var MIN_FREE_BYTES = 5 * 1024 * 1024; // 5 MB storage pressure threshold
  var SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  var SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  var NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
  var MUTATION_THRESHOLD = 15;

  var dbInstance = null;
  var idbUnavailable = false;
  var mutationCount = 0;
  var initialized = false;
  var uiHooks = {
    confirmRestore: null,
    onRestored: null,
    onSnapshotsChanged: null
  };

  function isAvailable() {
    return Boolean(!idbUnavailable && root.indexedDB);
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (dbInstance) {
        resolve(dbInstance);
        return;
      }
      if (idbUnavailable || !root.indexedDB) {
        idbUnavailable = true;
        reject(new Error('indexeddb-unavailable'));
        return;
      }
      try {
        var req = root.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = function (ev) {
          dbInstance = ev.target.result;
          dbInstance.onversionchange = function () {
            try { dbInstance.close(); } catch (e) {}
            dbInstance = null;
          };
          resolve(dbInstance);
        };
        req.onerror = function () {
          idbUnavailable = true;
          reject(req.error || new Error('indexeddb-open-failed'));
        };
        req.onblocked = function () {
          reject(new Error('indexeddb-blocked'));
        };
      } catch (e) {
        idbUnavailable = true;
        reject(e);
      }
    });
  }

  function idbGetAll(db) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var store = tx.objectStore(STORE_NAME);
        if (typeof store.getAll === 'function') {
          var req = store.getAll();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { reject(req.error || new Error('idb-getall-failed')); };
        } else {
          var items = [];
          var cursorReq = store.openCursor();
          cursorReq.onsuccess = function (ev) {
            var cursor = ev.target.result;
            if (cursor) {
              items.push(cursor.value);
              cursor.continue();
            } else {
              resolve(items);
            }
          };
          cursorReq.onerror = function () { reject(cursorReq.error || new Error('idb-cursor-failed')); };
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  function idbGetOne(db, id) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var store = tx.objectStore(STORE_NAME);
        var req = store.get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('idb-get-failed')); };
      } catch (e) {
        reject(e);
      }
    });
  }

  function idbPut(db, record) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        store.put(record);
        tx.oncomplete = function () { resolve(record); };
        tx.onerror = function () { reject(tx.error || new Error('idb-put-failed')); };
        tx.onabort = function () { reject(tx.error || new Error('idb-put-aborted')); };
      } catch (e) {
        reject(e);
      }
    });
  }

  function idbDeleteMany(db, ids) {
    if (!ids || ids.length === 0) return Promise.resolve(0);
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        for (var i = 0; i < ids.length; i++) {
          store.delete(ids[i]);
        }
        tx.oncomplete = function () { resolve(ids.length); };
        tx.onerror = function () { reject(tx.error || new Error('idb-delete-failed')); };
      } catch (e) {
        reject(e);
      }
    });
  }

  function mirrorToLocalStorage(jsonText) {
    try {
      root.localStorage.setItem(App.LATEST_BACKUP_KEY, jsonText);
      return true;
    } catch (e) {
      return false;
    }
  }

  function checkStoragePressure() {
    if (!root.navigator || !root.navigator.storage || typeof root.navigator.storage.estimate !== 'function') {
      return Promise.resolve(false);
    }
    try {
      return root.navigator.storage.estimate().then(function (est) {
        if (!est || typeof est.quota !== 'number' || typeof est.usage !== 'number') {
          return false;
        }
        return (est.quota - est.usage) < MIN_FREE_BYTES;
      }).catch(function () {
        return false;
      });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function isSafetyReason(reason) {
    return reason === 'restore' || reason === 'clear' || (typeof reason === 'string' && reason.indexOf('pre-') === 0);
  }

  function buildSnapshotId(reason) {
    if (isSafetyReason(reason)) {
      var cleanReason = String(reason).replace(/^pre-/, '').replace(/[^a-z0-9_-]/gi, '') || 'action';
      return 'pre-' + cleanReason + '-' + Date.now();
    }
    return App.getLocalTodayISO();
  }

  function pruneSnapshots() {
    return openDb().then(function (db) {
      return idbGetAll(db).then(function (all) {
        var daily = [];
        var safety = [];
        var other = [];
        for (var i = 0; i < all.length; i++) {
          var rec = all[i];
          if (!rec || typeof rec.id !== 'string') continue;
          if (/^\d{4}-\d{2}-\d{2}$/.test(rec.id)) {
            daily.push(rec);
          } else if (rec.id.indexOf('pre-') === 0) {
            safety.push(rec);
          } else {
            other.push(rec);
          }
        }

        var keepIds = {};

        // 1. Keep last 30 daily snapshots
        daily.sort(function (a, b) { return b.id.localeCompare(a.id); });
        for (var d = 0; d < daily.length && d < 30; d++) {
          keepIds[daily[d].id] = true;
        }

        // 2. Keep the first snapshot of each calendar month for the last 12 months
        var minMonthKey = App.shiftMonthKey(App.getCurrentMonthKey(), -11);
        var earliestByMonth = {};
        for (var m = 0; m < daily.length; m++) {
          var mk = daily[m].id.slice(0, 7);
          if (mk < minMonthKey) continue;
          if (!earliestByMonth[mk] || daily[m].id < earliestByMonth[mk]) {
            earliestByMonth[mk] = daily[m].id;
          }
        }
        var monthKeys = Object.keys(earliestByMonth);
        for (var k = 0; k < monthKeys.length; k++) {
          keepIds[earliestByMonth[monthKeys[k]]] = true;
        }

        // 3. Keep all pre- safety snapshots from the last 90 days
        var nowMs = Date.now();
        for (var s = 0; s < safety.length; s++) {
          var createdMs = Date.parse(safety[s].createdAt || '');
          if (!isFinite(createdMs) || (nowMs - createdMs) <= NINETY_DAYS_MS) {
            keepIds[safety[s].id] = true;
          }
        }

        var toDelete = [];
        for (var a = 0; a < all.length; a++) {
          if (all[a] && all[a].id && !keepIds[all[a].id]) {
            toDelete.push(all[a].id);
          }
        }
        return idbDeleteMany(db, toDelete);
      });
    }).catch(function () {
      return 0;
    });
  }

  function createSnapshot(reason) {
    var safeReason = reason || 'daily';
    return checkStoragePressure().then(function (lowSpace) {
      if (!lowSpace) return false;
      return pruneSnapshots().then(function () {
        return checkStoragePressure();
      });
    }).then(function (stillLowSpace) {
      if (stillLowSpace) {
        return { ok: false, skipped: 'storage-pressure' };
      }

      var payload = App.Store.exportPayload();
      var jsonStr = JSON.stringify(payload);
      var byteSize = jsonStr.length * 2;
      var entryCount = (payload.data && Array.isArray(payload.data.expenses)) ? payload.data.expenses.length : 0;
      var nowISO = new Date().toISOString();
      var snapId = buildSnapshotId(safeReason);
      var record = {
        id: snapId,
        createdAt: nowISO,
        reason: safeReason,
        entryCount: entryCount,
        byteSize: byteSize,
        payload: payload
      };

      // Always mirror newest snapshot into localStorage (quota-guarded)
      mirrorToLocalStorage(jsonStr);

      return openDb().then(function (db) {
        return idbPut(db, record).then(function () {
          mutationCount = 0;
          App.Store.setLastSnapshotAt(nowISO);
          pruneSnapshots();
          if (typeof uiHooks.onSnapshotsChanged === 'function') {
            try { uiHooks.onSnapshotsChanged(); } catch (e) {}
          }
          return { ok: true, id: snapId, createdAt: nowISO, entryCount: entryCount, byteSize: byteSize };
        });
      }).catch(function () {
        // Degrade silently to localStorage mirror without surfacing an error toast
        mutationCount = 0;
        App.Store.setLastSnapshotAt(nowISO);
        return { ok: false, fallbackMirror: true, id: snapId, createdAt: nowISO };
      });
    }).catch(function () {
      return { ok: false };
    });
  }

  function listSnapshots() {
    return openDb().then(function (db) {
      return idbGetAll(db).then(function (rows) {
        var list = [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r || !r.id) continue;
          var count = typeof r.entryCount === 'number'
            ? r.entryCount
            : ((r.payload && r.payload.data && Array.isArray(r.payload.data.expenses)) ? r.payload.data.expenses.length : 0);
          var bytes = typeof r.byteSize === 'number'
            ? r.byteSize
            : (r.payload ? JSON.stringify(r.payload).length * 2 : 0);
          list.push({
            id: r.id,
            createdAt: r.createdAt || '',
            reason: r.reason || 'daily',
            entryCount: count,
            byteSize: bytes
          });
        }
        list.sort(function (a, b) {
          return String(b.createdAt).localeCompare(String(a.createdAt));
        });
        return list;
      });
    }).catch(function () {
      return [];
    });
  }

  function getSnapshot(id) {
    return openDb().then(function (db) {
      return idbGetOne(db, id);
    }).catch(function () {
      return null;
    });
  }

  function performRestore(record) {
    if (!record || !record.payload) {
      return Promise.resolve({ ok: false, error: 'تعذر قراءة النسخة المختارة.' });
    }
    return createSnapshot('restore').then(function () {
      var rawJson = typeof record.payload === 'string' ? record.payload : JSON.stringify(record.payload);
      var validated = App.Store.validateImportJson(rawJson);
      if (!validated.ok) {
        return { ok: false, error: validated.error || 'النسخة الاحتياطية غير صالحة.' };
      }
      var saved = App.Store.applyImport(validated.data, 'replace');
      if (!saved) {
        return { ok: false, error: 'فشل حفظ البيانات المستعادة.' };
      }
      if (typeof uiHooks.onRestored === 'function') {
        try { uiHooks.onRestored(validated.stats, record); } catch (e) {}
      }
      return { ok: true, stats: validated.stats, record: record };
    });
  }

  function restoreSnapshot(id, skipConfirm) {
    return getSnapshot(id).then(function (record) {
      if (!record) {
        return { ok: false, error: 'النسخة المختارة غير موجودة.' };
      }
      if (!skipConfirm && typeof uiHooks.confirmRestore === 'function') {
        return new Promise(function (resolve) {
          uiHooks.confirmRestore(record, function (confirmed) {
            if (!confirmed) {
              resolve({ ok: false, cancelled: true });
              return;
            }
            performRestore(record).then(resolve).catch(function () {
              resolve({ ok: false, error: 'حصل خطأ أثناء الاستعادة.' });
            });
          });
        });
      }
      return performRestore(record);
    });
  }

  function shouldShowExportNudge() {
    var meta = App.Store.getBackupMeta();
    var now = Date.now();
    if (meta.nudgeSnoozedUntil) {
      var snoozeMs = Date.parse(meta.nudgeSnoozedUntil);
      if (isFinite(snoozeMs) && snoozeMs > now) {
        return false;
      }
    }
    if (!meta.lastExportAt) return true;
    var exportMs = Date.parse(meta.lastExportAt);
    if (!isFinite(exportMs)) return true;
    return (now - exportMs) > SEVEN_DAYS_MS;
  }

  function canShareBackupFile(file) {
    try {
      if (!root.navigator || typeof root.navigator.canShare !== 'function' || typeof root.navigator.share !== 'function') {
        return false;
      }
      return Boolean(root.navigator.canShare({ files: [file] }));
    } catch (e) {
      return false;
    }
  }

  // Google Drive auto-upload requires a registered OAuth client ID in Google Cloud,
  // which is intentionally not bundled into this offline static app.
  function uploadToDrive() {
    throw new Error('not-configured');
  }

  function setUIHooks(hooks) {
    if (!hooks || typeof hooks !== 'object') return;
    if (typeof hooks.confirmRestore === 'function') uiHooks.confirmRestore = hooks.confirmRestore;
    if (typeof hooks.onRestored === 'function') uiHooks.onRestored = hooks.onRestored;
    if (typeof hooks.onSnapshotsChanged === 'function') uiHooks.onSnapshotsChanged = hooks.onSnapshotsChanged;
  }

  function init() {
    if (initialized) return;
    initialized = true;

    // Trigger 1: On app start, create today's snapshot if none exists yet
    var todayId = App.getLocalTodayISO();
    openDb().then(function (db) {
      return idbGetOne(db, todayId).then(function (existing) {
        if (!existing) {
          return createSnapshot('daily');
        }
        return null;
      });
    }).catch(function () {
      // IndexedDB unavailable; mirror current state quietly if no snapshot recorded today
      var meta = App.Store.getBackupMeta();
      if (!meta.lastSnapshotAt || App.isoTimestampToLocalDateISO(meta.lastSnapshotAt) !== todayId) {
        createSnapshot('daily');
      }
    });

    // Trigger 2: Every 15 entry mutations (add / edit / delete)
    if (App.Store && typeof App.Store.onDataMutated === 'function') {
      App.Store.onDataMutated(function () {
        mutationCount += 1;
        if (mutationCount >= MUTATION_THRESHOLD) {
          mutationCount = 0;
          createSnapshot('auto');
        }
      });
    }

    // Trigger 3: When page goes hidden and last snapshot is > 6 hours old
    if (root.document && typeof root.document.addEventListener === 'function') {
      root.document.addEventListener('visibilitychange', function () {
        if (root.document.visibilityState !== 'hidden') return;
        var meta = App.Store.getBackupMeta();
        var lastMs = meta.lastSnapshotAt ? Date.parse(meta.lastSnapshotAt) : NaN;
        if (!isFinite(lastMs) || (Date.now() - lastMs) > SIX_HOURS_MS) {
          createSnapshot('visibility');
        }
      });
    }
  }

  App.Backup = {
    openDb: openDb,
    isAvailable: isAvailable,
    createSnapshot: createSnapshot,
    listSnapshots: listSnapshots,
    getSnapshot: getSnapshot,
    restoreSnapshot: restoreSnapshot,
    pruneSnapshots: pruneSnapshots,
    shouldShowExportNudge: shouldShowExportNudge,
    canShareBackupFile: canShareBackupFile,
    uploadToDrive: uploadToDrive,
    setUIHooks: setUIHooks,
    init: init
  };
})(window);
