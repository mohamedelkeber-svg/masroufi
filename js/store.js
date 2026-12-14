/* =========================================================
   Masroufi — LocalStorage Store, Recurring Engine & Backup
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi = root.Masroufi || {};

  function createEmptyState() {
    return {
      version: App.SCHEMA_VERSION,
      expenses: [],
      recurringRules: [],
      skippedRecurring: {},
      defaultBudget: null,
      monthlyBudgets: {},
      openingBalance: 0,
      categoryBudgets: {
        default: {},
        months: {}
      },
      customCategories: [],
      hiddenCategories: [],
      backup: {
        lastExportAt: null,
        lastSnapshotAt: null,
        nudgeSnoozedUntil: null
      }
    };
  }

  function roundMoney(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function buildCustomCatLookup(customList) {
    var map = {};
    if (Array.isArray(customList)) {
      for (var i = 0; i < customList.length; i++) {
        map[customList[i].id] = customList[i];
      }
    }
    return map;
  }

  function isExpenseCategoryValid(catId, customLookup) {
    if (App.CATEGORY_MAP[catId]) return true;
    if (customLookup) return Boolean(customLookup[catId]);
    return App.isValidCategory(catId);
  }

  function sanitizeCustomCategories(rawList) {
    var out = [];
    var seen = {};
    if (!Array.isArray(rawList)) return out;
    for (var i = 0; i < rawList.length; i++) {
      var item = rawList[i];
      if (!item || typeof item !== 'object') continue;
      var rawLabel = typeof item.label === 'string' ? item.label : (typeof item.id === 'string' ? item.id : '');
      var cleanLabel = rawLabel.trim().slice(0, 32);
      if (!cleanLabel || App.CATEGORY_MAP[cleanLabel] || seen[cleanLabel]) continue;
      var pal = App.CUSTOM_CATEGORY_PALETTE[out.length % App.CUSTOM_CATEGORY_PALETTE.length];
      var color = (typeof item.color === 'string' && App.isSafeCssColor(item.color)) ? item.color.trim() : pal.color;
      var tint = (typeof item.tint === 'string' && App.isSafeCssColor(item.tint)) ? item.tint.trim() : pal.tint;
      seen[cleanLabel] = true;
      out.push({
        id: cleanLabel,
        label: cleanLabel,
        color: color,
        tint: tint,
        icon: App.CUSTOM_CATEGORY_ICON
      });
    }
    return out;
  }

  function sanitizeHiddenCategories(rawList) {
    var out = [];
    var seen = {};
    if (!Array.isArray(rawList)) return out;
    for (var i = 0; i < rawList.length; i++) {
      var id = typeof rawList[i] === 'string' ? rawList[i].trim() : '';
      if (!id || !App.CATEGORY_MAP[id] || seen[id]) continue;
      seen[id] = true;
      out.push(id);
    }
    return out;
  }

  function sanitizeExpense(raw, customLookup) {
    if (!raw || typeof raw !== 'object') return null;
    var amount = roundMoney(raw.amount);
    if (!isFinite(amount) || amount <= 0) return null;
    var date = typeof raw.date === 'string' ? raw.date.trim() : '';
    if (!App.isValidISODate(date)) return null;
    var type = raw.type === 'income' ? 'income' : 'expense';
    var category;
    if (type === 'income') {
      category = App.isValidIncomeCategory(raw.category) ? raw.category : 'أخرى';
    } else {
      category = isExpenseCategoryValid(raw.category, customLookup) ? raw.category : 'أخرى';
    }
    var note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
    var id = (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : App.createId('exp');
    var recurringRuleId = (typeof raw.recurringRuleId === 'string' && raw.recurringRuleId.trim()) ? raw.recurringRuleId.trim() : null;
    return {
      id: id,
      amount: amount,
      category: category,
      date: date,
      note: note,
      type: type,
      isRecurring: Boolean(raw.isRecurring && recurringRuleId),
      recurringRuleId: recurringRuleId,
      createdAt: (typeof raw.createdAt === 'string' && raw.createdAt) ? raw.createdAt : new Date().toISOString()
    };
  }

  function sanitizeRule(raw, customLookup) {
    if (!raw || typeof raw !== 'object') return null;
    var amount = roundMoney(raw.amount);
    if (!isFinite(amount) || amount <= 0) return null;

    var type = raw.type === 'income' ? 'income' : 'expense';
    var frequency = (raw.frequency === 'weekly' || raw.frequency === 'yearly') ? raw.frequency : 'monthly';
    var rawDay = Math.max(1, Math.min(31, Math.round(Number(raw.dayOfMonth) || 1)));

    var startDate = (typeof raw.startDate === 'string' && App.isValidISODate(raw.startDate.trim()))
      ? raw.startDate.trim()
      : null;
    if (!startDate) {
      var fallbackStartMonth = typeof raw.startMonth === 'string' ? raw.startMonth.trim() : '';
      if (!App.isValidMonthKey(fallbackStartMonth)) return null;
      startDate = App.clampDayToMonth(fallbackStartMonth, rawDay);
    }

    var endDate = null;
    if (typeof raw.endDate === 'string' && App.isValidISODate(raw.endDate.trim())) {
      endDate = raw.endDate.trim();
    } else if (typeof raw.endMonth === 'string' && App.isValidMonthKey(raw.endMonth.trim())) {
      endDate = App.clampDayToMonth(raw.endMonth.trim(), rawDay);
    }
    if (endDate && endDate < startDate) return null;

    var startMonth = startDate.slice(0, 7);
    var endMonth = endDate ? endDate.slice(0, 7) : null;

    var dayOfMonth = null;
    var monthOfYear = null;
    var weekday = null;
    if (frequency === 'weekly') {
      var wd = Number(raw.weekday);
      weekday = (raw.weekday !== null && raw.weekday !== undefined && isFinite(wd) && wd >= 0 && wd <= 6)
        ? Math.floor(wd)
        : App.getWeekdayFromISO(startDate);
    } else if (frequency === 'yearly') {
      dayOfMonth = (raw.dayOfMonth !== null && raw.dayOfMonth !== undefined && isFinite(Number(raw.dayOfMonth)))
        ? Math.max(1, Math.min(31, Math.round(Number(raw.dayOfMonth))))
        : Number(startDate.slice(8, 10));
      var moy = Number(raw.monthOfYear);
      monthOfYear = (raw.monthOfYear !== null && raw.monthOfYear !== undefined && isFinite(moy) && moy >= 1 && moy <= 12)
        ? Math.floor(moy)
        : Number(startDate.slice(5, 7));
    } else {
      dayOfMonth = (raw.dayOfMonth !== null && raw.dayOfMonth !== undefined && isFinite(Number(raw.dayOfMonth)))
        ? Math.max(1, Math.min(31, Math.round(Number(raw.dayOfMonth))))
        : Number(startDate.slice(8, 10));
    }

    var category;
    if (type === 'income') {
      category = App.isValidIncomeCategory(raw.category) ? raw.category : 'أخرى';
    } else {
      category = isExpenseCategoryValid(raw.category, customLookup) ? raw.category : 'أخرى';
    }
    var note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
    var id = (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : App.createId('rec');

    return {
      id: id,
      amount: amount,
      category: category,
      note: note,
      createdAt: (typeof raw.createdAt === 'string' && raw.createdAt) ? raw.createdAt : new Date().toISOString(),
      type: type,
      frequency: frequency,
      dayOfMonth: dayOfMonth,
      monthOfYear: monthOfYear,
      weekday: weekday,
      startDate: startDate,
      endDate: endDate,
      startMonth: startMonth,
      endMonth: endMonth
    };
  }

  function sanitizeCategoryBudgets(rawBudgets, customLookup) {
    var out = { default: {}, months: {} };
    if (!rawBudgets || typeof rawBudgets !== 'object') return out;

    if (rawBudgets.default && typeof rawBudgets.default === 'object') {
      var dKeys = Object.keys(rawBudgets.default);
      for (var i = 0; i < dKeys.length; i++) {
        var cid = dKeys[i];
        var amt = roundMoney(rawBudgets.default[cid]);
        if (isExpenseCategoryValid(cid, customLookup) && isFinite(amt) && amt > 0) {
          out.default[cid] = amt;
        }
      }
    }

    if (rawBudgets.months && typeof rawBudgets.months === 'object') {
      var mKeys = Object.keys(rawBudgets.months);
      for (var m = 0; m < mKeys.length; m++) {
        var mk = mKeys[m];
        if (!App.isValidMonthKey(mk)) continue;
        var monthMap = rawBudgets.months[mk];
        if (!monthMap || typeof monthMap !== 'object') continue;
        var cleanMonth = {};
        var cKeys = Object.keys(monthMap);
        var hasAny = false;
        for (var c = 0; c < cKeys.length; c++) {
          var catId = cKeys[c];
          var val = roundMoney(monthMap[catId]);
          if (isExpenseCategoryValid(catId, customLookup) && isFinite(val) && val > 0) {
            cleanMonth[catId] = val;
            hasAny = true;
          }
        }
        if (hasAny) {
          out.months[mk] = cleanMonth;
        }
      }
    }

    return out;
  }

  function sanitizeBackupMeta(rawBackup) {
    var out = {
      lastExportAt: null,
      lastSnapshotAt: null,
      nudgeSnoozedUntil: null
    };
    if (!rawBackup || typeof rawBackup !== 'object') return out;
    if (typeof rawBackup.lastExportAt === 'string' && rawBackup.lastExportAt.trim()) {
      out.lastExportAt = rawBackup.lastExportAt.trim();
    }
    if (typeof rawBackup.lastSnapshotAt === 'string' && rawBackup.lastSnapshotAt.trim()) {
      out.lastSnapshotAt = rawBackup.lastSnapshotAt.trim();
    }
    if (typeof rawBackup.nudgeSnoozedUntil === 'string' && rawBackup.nudgeSnoozedUntil.trim()) {
      out.nudgeSnoozedUntil = rawBackup.nudgeSnoozedUntil.trim();
    }
    return out;
  }

  function sanitizeStateObject(raw) {
    var clean = createEmptyState();
    if (!raw || typeof raw !== 'object') return clean;

    clean.customCategories = sanitizeCustomCategories(raw.customCategories);
    clean.hiddenCategories = sanitizeHiddenCategories(raw.hiddenCategories);
    var customLookup = buildCustomCatLookup(clean.customCategories);

    var seenExp = {};
    if (Array.isArray(raw.expenses)) {
      for (var i = 0; i < raw.expenses.length; i++) {
        var exp = sanitizeExpense(raw.expenses[i], customLookup);
        if (exp && !seenExp[exp.id]) {
          seenExp[exp.id] = true;
          clean.expenses.push(exp);
        }
      }
    }

    var seenRule = {};
    if (Array.isArray(raw.recurringRules)) {
      for (var j = 0; j < raw.recurringRules.length; j++) {
        var rule = sanitizeRule(raw.recurringRules[j], customLookup);
        if (rule && !seenRule[rule.id]) {
          seenRule[rule.id] = true;
          clean.recurringRules.push(rule);
        }
      }
    }

    if (raw.skippedRecurring && typeof raw.skippedRecurring === 'object') {
      var keys = Object.keys(raw.skippedRecurring);
      for (var k = 0; k < keys.length; k++) {
        if (raw.skippedRecurring[keys[k]]) {
          clean.skippedRecurring[keys[k]] = true;
        }
      }
    }

    var defB = roundMoney(raw.defaultBudget);
    clean.defaultBudget = (isFinite(defB) && defB > 0) ? defB : null;

    if (raw.monthlyBudgets && typeof raw.monthlyBudgets === 'object') {
      var mKeys = Object.keys(raw.monthlyBudgets);
      for (var m = 0; m < mKeys.length; m++) {
        var mk = mKeys[m];
        var mb = roundMoney(raw.monthlyBudgets[mk]);
        if (App.isValidMonthKey(mk) && isFinite(mb) && mb > 0) {
          clean.monthlyBudgets[mk] = mb;
        }
      }
    }

    var ob = roundMoney(raw.openingBalance);
    clean.openingBalance = isFinite(ob) ? ob : 0;

    clean.categoryBudgets = sanitizeCategoryBudgets(raw.categoryBudgets, customLookup);
    clean.backup = sanitizeBackupMeta(raw.backup);

    return clean;
  }

  function migrateState(raw, isLiveStorage) {
    if (!raw || typeof raw !== 'object') {
      return { state: createEmptyState(), didMigrate: false };
    }

    // Step 1: Already version 2 or higher -> sanitize (filling absent v2 defaults) and stop
    if (Number(raw.version) >= 2) {
      return { state: sanitizeStateObject(raw), didMigrate: false };
    }

    // Step 2: Preserve pristine v1 backup in localStorage once (live storage only)
    if (isLiveStorage) {
      try {
        if (root.localStorage.getItem(App.PRE_V2_BACKUP_KEY) === null) {
          root.localStorage.setItem(App.PRE_V2_BACKUP_KEY, JSON.stringify(raw));
        }
      } catch (bakErr) {
        // Continue migration if backup key cannot be written; save step will still validate
      }
    }

    // Step 3: Expenses gain type: 'expense'
    var migratedExpenses = [];
    if (Array.isArray(raw.expenses)) {
      for (var i = 0; i < raw.expenses.length; i++) {
        var rExp = raw.expenses[i];
        if (!rExp || typeof rExp !== 'object') continue;
        migratedExpenses.push({
          id: rExp.id,
          amount: rExp.amount,
          category: rExp.category,
          date: rExp.date,
          note: rExp.note,
          type: rExp.type === 'income' ? 'income' : 'expense',
          isRecurring: rExp.isRecurring,
          recurringRuleId: rExp.recurringRuleId,
          createdAt: rExp.createdAt
        });
      }
    }

    // Step 4: Recurring rules gain frequency, type, monthOfYear, weekday, startDate, endDate
    var migratedRules = [];
    var ruleById = {};
    if (Array.isArray(raw.recurringRules)) {
      for (var j = 0; j < raw.recurringRules.length; j++) {
        var rRule = raw.recurringRules[j];
        if (!rRule || typeof rRule !== 'object') continue;
        var dom = Math.max(1, Math.min(31, Math.round(Number(rRule.dayOfMonth) || 1)));
        var sMonth = typeof rRule.startMonth === 'string' ? rRule.startMonth.trim() : '';
        var eMonth = (typeof rRule.endMonth === 'string' && App.isValidMonthKey(rRule.endMonth.trim()))
          ? rRule.endMonth.trim()
          : null;
        var sDate = (typeof rRule.startDate === 'string' && App.isValidISODate(rRule.startDate.trim()))
          ? rRule.startDate.trim()
          : (App.isValidMonthKey(sMonth) ? App.clampDayToMonth(sMonth, dom) : null);
        var eDate = (typeof rRule.endDate === 'string' && App.isValidISODate(rRule.endDate.trim()))
          ? rRule.endDate.trim()
          : (eMonth ? App.clampDayToMonth(eMonth, dom) : null);
        if (!sDate) continue;

        var upRule = {
          id: rRule.id,
          amount: rRule.amount,
          category: rRule.category,
          note: rRule.note,
          createdAt: rRule.createdAt,
          type: rRule.type === 'income' ? 'income' : 'expense',
          frequency: (rRule.frequency === 'weekly' || rRule.frequency === 'yearly') ? rRule.frequency : 'monthly',
          dayOfMonth: dom,
          monthOfYear: null,
          weekday: null,
          startDate: sDate,
          endDate: eDate,
          startMonth: sDate.slice(0, 7),
          endMonth: eDate ? eDate.slice(0, 7) : null
        };
        migratedRules.push(upRule);
        if (typeof upRule.id === 'string' && upRule.id.trim()) {
          ruleById[upRule.id.trim()] = upRule;
        }
      }
    }

    // Step 5: Convert old skip keys "recId:YYYY-MM" -> "recId:YYYY-MM-DD", drop orphaned rules
    var migratedSkipped = {};
    if (raw.skippedRecurring && typeof raw.skippedRecurring === 'object') {
      var skipKeys = Object.keys(raw.skippedRecurring);
      for (var k = 0; k < skipKeys.length; k++) {
        var sk = skipKeys[k];
        if (!raw.skippedRecurring[sk]) continue;
        var sep = sk.lastIndexOf(':');
        if (sep <= 0) continue;
        var rId = sk.slice(0, sep);
        var part = sk.slice(sep + 1);
        var linkedRule = ruleById[rId];
        if (!linkedRule) continue;

        if (App.isValidISODate(part)) {
          migratedSkipped[rId + ':' + part] = true;
        } else if (App.isValidMonthKey(part)) {
          migratedSkipped[rId + ':' + App.clampDayToMonth(part, linkedRule.dayOfMonth)] = true;
        }
      }
    }

    // Step 6: Populate v2 defaults when absent & run through sanitizers
    var candidate = {
      version: App.SCHEMA_VERSION,
      expenses: migratedExpenses,
      recurringRules: migratedRules,
      skippedRecurring: migratedSkipped,
      defaultBudget: raw.defaultBudget,
      monthlyBudgets: raw.monthlyBudgets,
      openingBalance: (raw.openingBalance !== undefined && raw.openingBalance !== null) ? raw.openingBalance : 0,
      categoryBudgets: raw.categoryBudgets || { default: {}, months: {} },
      customCategories: Array.isArray(raw.customCategories) ? raw.customCategories : [],
      hiddenCategories: Array.isArray(raw.hiddenCategories) ? raw.hiddenCategories : [],
      backup: raw.backup || { lastExportAt: null, lastSnapshotAt: null, nudgeSnoozedUntil: null }
    };

    return { state: sanitizeStateObject(candidate), didMigrate: true };
  }

  var state = createEmptyState();
  var lastSaveOk = true;
  var saveErrorHandler = null;
  var pendingLoadError = null;
  var mutationHandlers = [];

  function notifyDataMutated(action) {
    for (var i = 0; i < mutationHandlers.length; i++) {
      try {
        mutationHandlers[i](action);
      } catch (e) {}
    }
  }

  function onDataMutated(cb) {
    if (typeof cb === 'function') {
      mutationHandlers.push(cb);
    }
  }

  function loadFromStorage() {
    pendingLoadError = null;
    try {
      var rawText = root.localStorage.getItem(App.STORAGE_KEY);
      if (!rawText) {
        state = createEmptyState();
        App.setCustomCategories([]);
        return;
      }
      var parsed = JSON.parse(rawText);
      var migrated = migrateState(parsed, true);
      if (migrated.didMigrate) {
        var serialized = JSON.stringify(migrated.state);
        root.localStorage.setItem(App.STORAGE_KEY, serialized);
      }
      state = migrated.state;
      App.setCustomCategories(state.customCategories);
      lastSaveOk = true;
    } catch (e) {
      state = createEmptyState();
      App.setCustomCategories([]);
      lastSaveOk = false;
      pendingLoadError = e;
      if (typeof saveErrorHandler === 'function') {
        pendingLoadError = null;
        saveErrorHandler(e);
      }
    }
  }

  function saveToStorage() {
    try {
      root.localStorage.setItem(App.STORAGE_KEY, JSON.stringify(state));
      lastSaveOk = true;
      return true;
    } catch (e) {
      lastSaveOk = false;
      if (typeof saveErrorHandler === 'function') {
        saveErrorHandler(e);
      }
      return false;
    }
  }

  function onSaveError(cb) {
    saveErrorHandler = typeof cb === 'function' ? cb : null;
    if (saveErrorHandler && pendingLoadError) {
      var err = pendingLoadError;
      pendingLoadError = null;
      saveErrorHandler(err);
    }
  }

  function wasLastSaveOk() {
    return lastSaveOk;
  }

  function findRuleIndex(ruleId) {
    for (var i = 0; i < state.recurringRules.length; i++) {
      if (state.recurringRules[i].id === ruleId) return i;
    }
    return -1;
  }

  function findExpenseIndex(expId) {
    for (var i = 0; i < state.expenses.length; i++) {
      if (state.expenses[i].id === expId) return i;
    }
    return -1;
  }

  function getRuleOccurrenceDatesInMonth(rule, monthKey) {
    var parsed = App.parseMonthKey(monthKey);
    var freq = rule.frequency || 'monthly';
    if (freq === 'weekly') {
      var targetWd = (typeof rule.weekday === 'number') ? rule.weekday : App.getWeekdayFromISO(rule.startDate);
      var totalDays = App.daysInMonth(monthKey);
      var dates = [];
      for (var d = 1; d <= totalDays; d++) {
        var dt = new Date(parsed.year, parsed.month - 1, d);
        if (dt.getDay() === targetWd) {
          dates.push(monthKey + '-' + App.pad2(d));
        }
      }
      return dates;
    }
    if (freq === 'yearly') {
      var targetMonth = rule.monthOfYear || Number(rule.startDate.slice(5, 7));
      if (parsed.month !== targetMonth) return [];
      var yDay = rule.dayOfMonth || Number(rule.startDate.slice(8, 10));
      return [App.clampDayToMonth(monthKey, yDay)];
    }
    var mDay = rule.dayOfMonth || Number(rule.startDate.slice(8, 10));
    return [App.clampDayToMonth(monthKey, mDay)];
  }

  function materializeMonthRecurringInternal(monthKey, todayISO) {
    var created = 0;

    for (var r = 0; r < state.recurringRules.length; r++) {
      var rule = state.recurringRules[r];
      if (rule.startMonth && monthKey < rule.startMonth) continue;
      if (rule.endMonth && monthKey > rule.endMonth) continue;

      var occurrences = getRuleOccurrenceDatesInMonth(rule, monthKey);
      for (var o = 0; o < occurrences.length; o++) {
        var occDate = occurrences[o];
        if (occDate > todayISO) continue;
        if (rule.startDate && occDate < rule.startDate) continue;
        if (rule.endDate && occDate > rule.endDate) continue;

        var skipKey = rule.id + ':' + occDate;
        if (state.skippedRecurring[skipKey]) continue;

        var exists = false;
        for (var e = 0; e < state.expenses.length; e++) {
          var exp = state.expenses[e];
          if (exp.recurringRuleId === rule.id && exp.date === occDate) {
            exists = true;
            break;
          }
        }

        if (!exists) {
          state.expenses.push({
            id: App.createId('exp'),
            amount: rule.amount,
            category: rule.category,
            date: occDate,
            note: rule.note,
            type: rule.type === 'income' ? 'income' : 'expense',
            isRecurring: true,
            recurringRuleId: rule.id,
            createdAt: new Date().toISOString()
          });
          created++;
        }
      }
    }

    return created;
  }

  function ensureRecurringUpTo(targetMonthKey) {
    if (state.recurringRules.length === 0) return { totalCreated: 0, targetCreated: 0 };
    var currentMonth = App.getCurrentMonthKey();
    var todayISO = App.getLocalTodayISO();
    var capMonth = (targetMonthKey && App.isValidMonthKey(targetMonthKey) && targetMonthKey < currentMonth)
      ? targetMonthKey
      : currentMonth;

    var earliestMonth = null;
    for (var r = 0; r < state.recurringRules.length; r++) {
      var sm = state.recurringRules[r].startMonth;
      if (sm && App.isValidMonthKey(sm) && sm <= capMonth) {
        if (!earliestMonth || sm < earliestMonth) {
          earliestMonth = sm;
        }
      }
    }
    if (!earliestMonth) return { totalCreated: 0, targetCreated: 0 };

    // Safety cap: at most 240 months (20 years) lookback
    var minAllowedMonth = App.shiftMonthKey(capMonth, -240);
    if (earliestMonth < minAllowedMonth) earliestMonth = minAllowedMonth;

    var totalCreated = 0;
    var targetCreated = 0;
    var mk = earliestMonth;
    var guard = 0;
    while (mk <= capMonth && guard < 245) {
      var cnt = materializeMonthRecurringInternal(mk, todayISO);
      totalCreated += cnt;
      if (mk === targetMonthKey) targetCreated += cnt;
      mk = App.shiftMonthKey(mk, 1);
      guard++;
    }

    if (totalCreated > 0) {
      if (!saveToStorage()) return { totalCreated: 0, targetCreated: 0 };
    }
    return { totalCreated: totalCreated, targetCreated: targetCreated };
  }

  function ensureMonthRecurring(monthKey) {
    if (!App.isValidMonthKey(monthKey)) return 0;
    // Never generate or persist recurring items for future months while browsing
    var currentMonth = App.getCurrentMonthKey();
    if (monthKey > currentMonth) return 0;
    var res = ensureRecurringUpTo(monthKey);
    return res.targetCreated;
  }

  function alignFirstRecurringDate(isoDate, sched) {
    if (!App.isValidISODate(isoDate) || !sched) return isoDate;
    if (sched.frequency === 'weekly' && typeof sched.weekday === 'number') {
      var curWd = App.getWeekdayFromISO(isoDate);
      if (curWd !== sched.weekday) {
        var delta = (sched.weekday - curWd + 7) % 7;
        return App.shiftDaysISO(isoDate, delta);
      }
      return isoDate;
    }
    if (sched.frequency === 'yearly' && sched.monthOfYear && sched.dayOfMonth) {
      var yr = isoDate.slice(0, 4);
      var targetYM = yr + '-' + App.pad2(sched.monthOfYear);
      return App.clampDayToMonth(targetYM, sched.dayOfMonth);
    }
    if (sched.frequency === 'monthly' && sched.dayOfMonth) {
      var curDom = Number(isoDate.slice(8, 10));
      if (curDom !== sched.dayOfMonth) {
        return App.clampDayToMonth(isoDate.slice(0, 7), sched.dayOfMonth);
      }
    }
    return isoDate;
  }

  function buildRuleScheduleFields(input, isoDate) {
    var freq = (input.frequency === 'weekly' || input.frequency === 'yearly') ? input.frequency : 'monthly';
    var dateDay = Number(isoDate.slice(8, 10));
    var dateMonth = Number(isoDate.slice(5, 7));
    var dayOfMonth = null;
    var monthOfYear = null;
    var weekday = null;

    if (freq === 'weekly') {
      var wdRaw = input.weekday;
      weekday = (wdRaw !== null && wdRaw !== undefined && wdRaw !== '' && isFinite(Number(wdRaw)) && Number(wdRaw) >= 0 && Number(wdRaw) <= 6)
        ? Math.floor(Number(wdRaw))
        : App.getWeekdayFromISO(isoDate);
    } else if (freq === 'yearly') {
      dayOfMonth = (input.dayOfMonth !== null && input.dayOfMonth !== undefined && input.dayOfMonth !== '' && isFinite(Number(input.dayOfMonth)))
        ? Math.max(1, Math.min(31, Math.round(Number(input.dayOfMonth))))
        : dateDay;
      monthOfYear = (input.monthOfYear !== null && input.monthOfYear !== undefined && input.monthOfYear !== '' && isFinite(Number(input.monthOfYear)))
        ? Math.max(1, Math.min(12, Math.round(Number(input.monthOfYear))))
        : dateMonth;
    } else {
      dayOfMonth = (input.dayOfMonth !== null && input.dayOfMonth !== undefined && input.dayOfMonth !== '' && isFinite(Number(input.dayOfMonth)))
        ? Math.max(1, Math.min(31, Math.round(Number(input.dayOfMonth))))
        : dateDay;
    }

    return {
      frequency: freq,
      dayOfMonth: dayOfMonth,
      monthOfYear: monthOfYear,
      weekday: weekday
    };
  }

  function addExpense(input) {
    var amount = roundMoney(input.amount);
    if (!isFinite(amount) || amount <= 0) {
      throw new Error('المبلغ لازم يكون رقم أكبر من صفر');
    }
    if (!App.isValidISODate(input.date)) {
      throw new Error('التاريخ غير صحيح');
    }
    var type = input.type === 'income' ? 'income' : 'expense';
    var category;
    if (type === 'income') {
      category = App.isValidIncomeCategory(input.category) ? input.category : 'أخرى';
    } else {
      category = App.isValidCategory(input.category) ? input.category : 'أخرى';
    }
    var note = String(input.note || '').trim().slice(0, 120);
    var isRecurring = Boolean(input.isRecurring);
    var recurringRuleId = null;
    var effectiveDate = input.date;

    if (isRecurring) {
      var sched = buildRuleScheduleFields(input, input.date);
      effectiveDate = alignFirstRecurringDate(input.date, sched);
      var rule = {
        id: App.createId('rec'),
        amount: amount,
        category: category,
        note: note,
        createdAt: new Date().toISOString(),
        type: type,
        frequency: sched.frequency,
        dayOfMonth: sched.dayOfMonth,
        monthOfYear: sched.monthOfYear,
        weekday: sched.weekday,
        startDate: effectiveDate,
        endDate: null,
        startMonth: effectiveDate.slice(0, 7),
        endMonth: null
      };
      state.recurringRules.push(rule);
      recurringRuleId = rule.id;
    }

    var expense = {
      id: App.createId('exp'),
      amount: amount,
      category: category,
      date: effectiveDate,
      note: note,
      type: type,
      isRecurring: isRecurring,
      recurringRuleId: recurringRuleId,
      createdAt: new Date().toISOString()
    };

    state.expenses.push(expense);
    if (saveToStorage()) {
      notifyDataMutated('add');
    }
    return expense;
  }

  function updateExpense(id, input) {
    var idx = findExpenseIndex(id);
    if (idx === -1) throw new Error('المصروف غير موجود');

    var amount = roundMoney(input.amount);
    if (!isFinite(amount) || amount <= 0) {
      throw new Error('المبلغ لازم يكون رقم أكبر من صفر');
    }
    if (!App.isValidISODate(input.date)) {
      throw new Error('التاريخ غير صحيح');
    }

    var existing = state.expenses[idx];
    var oldDate = existing.date;
    var type = (input.type === 'income' || input.type === 'expense') ? input.type : (existing.type || 'expense');
    var category;
    if (type === 'income') {
      category = App.isValidIncomeCategory(input.category) ? input.category : 'أخرى';
    } else {
      category = App.isValidCategory(input.category) ? input.category : 'أخرى';
    }
    var note = String(input.note || '').trim().slice(0, 120);
    var wantRecurring = Boolean(input.isRecurring);

    existing.type = type;
    existing.amount = amount;
    existing.category = category;
    existing.date = input.date;
    existing.note = note;

    if (existing.recurringRuleId && input.date !== oldDate) {
      // Prevent recreating the moved recurring item on its old date
      state.skippedRecurring[existing.recurringRuleId + ':' + oldDate] = true;
    }

    if (existing.recurringRuleId && wantRecurring) {
      if (input.date !== oldDate && state.skippedRecurring[existing.recurringRuleId + ':' + input.date]) {
        delete state.skippedRecurring[existing.recurringRuleId + ':' + input.date];
      }
      var rIdx = findRuleIndex(existing.recurringRuleId);
      if (rIdx !== -1) {
        var rule = state.recurringRules[rIdx];
        var prevFreq = rule.frequency || 'monthly';
        var prevDom = rule.dayOfMonth;
        var prevMoy = rule.monthOfYear;
        var prevWd = rule.weekday;

        var nextInput = {
          frequency: input.frequency || rule.frequency || 'monthly',
          dayOfMonth: (input.dayOfMonth !== undefined) ? input.dayOfMonth : ((input.date !== oldDate) ? Number(input.date.slice(8, 10)) : rule.dayOfMonth),
          monthOfYear: (input.monthOfYear !== undefined) ? input.monthOfYear : rule.monthOfYear,
          weekday: (input.weekday !== undefined) ? input.weekday : rule.weekday
        };
        var schedUp = buildRuleScheduleFields(nextInput, input.date);
        rule.type = type;
        rule.amount = amount;
        rule.category = category;
        rule.note = note;
        rule.frequency = schedUp.frequency;
        rule.dayOfMonth = schedUp.dayOfMonth;
        rule.monthOfYear = schedUp.monthOfYear;
        rule.weekday = schedUp.weekday;
        if (input.date < rule.startDate) {
          rule.startDate = input.date;
          rule.startMonth = input.date.slice(0, 7);
        }
        if (rule.endDate && input.date > rule.endDate) {
          rule.endDate = null;
          rule.endMonth = null;
        }

        var scheduleChanged =
          rule.frequency !== prevFreq ||
          rule.dayOfMonth !== prevDom ||
          rule.monthOfYear !== prevMoy ||
          rule.weekday !== prevWd;

        if (scheduleChanged) {
          // Drop stale materialized future rows so ensureRecurringUpTo regenerates exact new dates without duplicates
          var cleanedFuture = [];
          for (var cf = 0; cf < state.expenses.length; cf++) {
            var cand = state.expenses[cf];
            if (cand.id !== existing.id && cand.recurringRuleId === existing.recurringRuleId && cand.date > input.date) {
              continue;
            }
            cleanedFuture.push(cand);
          }
          state.expenses = cleanedFuture;
        } else {
          // Keep any already-materialized future instances aligned with updated recurring rule metadata
          for (var f = 0; f < state.expenses.length; f++) {
            var fut = state.expenses[f];
            if (fut.id !== existing.id && fut.recurringRuleId === existing.recurringRuleId && fut.date > input.date) {
              fut.type = type;
              fut.amount = amount;
              fut.category = category;
              fut.note = note;
            }
          }
        }
      }
      existing.isRecurring = true;
    } else if (existing.recurringRuleId && !wantRecurring) {
      var dayBefore = App.shiftDaysISO(oldDate, -1);
      var removedRuleId = existing.recurringRuleId;
      var oldRuleIdx = findRuleIndex(removedRuleId);
      if (oldRuleIdx !== -1) {
        var oldRule = state.recurringRules[oldRuleIdx];
        if (dayBefore < oldRule.startDate) {
          state.recurringRules.splice(oldRuleIdx, 1);
        } else {
          oldRule.endDate = dayBefore;
          oldRule.endMonth = dayBefore.slice(0, 7);
        }
      }
      existing.isRecurring = false;
      existing.recurringRuleId = null;
      var remaining = [];
      for (var u = 0; u < state.expenses.length; u++) {
        var cur = state.expenses[u];
        if (cur.recurringRuleId === removedRuleId && cur.date > oldDate) {
          continue;
        }
        remaining.push(cur);
      }
      state.expenses = remaining;
    } else if (!existing.recurringRuleId && wantRecurring) {
      var newSched = buildRuleScheduleFields(input, input.date);
      var createdRule = {
        id: App.createId('rec'),
        amount: amount,
        category: category,
        note: note,
        createdAt: new Date().toISOString(),
        type: type,
        frequency: newSched.frequency,
        dayOfMonth: newSched.dayOfMonth,
        monthOfYear: newSched.monthOfYear,
        weekday: newSched.weekday,
        startDate: input.date,
        endDate: null,
        startMonth: input.date.slice(0, 7),
        endMonth: null
      };
      state.recurringRules.push(createdRule);
      existing.isRecurring = true;
      existing.recurringRuleId = createdRule.id;
    } else {
      existing.isRecurring = false;
      existing.recurringRuleId = null;
    }

    if (saveToStorage()) {
      notifyDataMutated('update');
    }
    return existing;
  }

  function deleteExpense(id, mode) {
    var idx = findExpenseIndex(id);
    if (idx === -1) return false;

    var exp = state.expenses[idx];
    var expDate = exp.date;
    var ruleId = exp.recurringRuleId;

    state.expenses.splice(idx, 1);

    if (ruleId) {
      if (mode === 'stop_recurring') {
        var dayBefore = App.shiftDaysISO(expDate, -1);
        var rIdx = findRuleIndex(ruleId);
        if (rIdx !== -1) {
          if (dayBefore < state.recurringRules[rIdx].startDate) {
            state.recurringRules.splice(rIdx, 1);
          } else {
            state.recurringRules[rIdx].endDate = dayBefore;
            state.recurringRules[rIdx].endMonth = dayBefore.slice(0, 7);
          }
        }
        // Remove any already-materialized later rows of this rule
        var kept = [];
        for (var i = 0; i < state.expenses.length; i++) {
          var item = state.expenses[i];
          if (item.recurringRuleId === ruleId && item.date > expDate) {
            continue;
          }
          kept.push(item);
        }
        state.expenses = kept;
      } else {
        state.skippedRecurring[ruleId + ':' + expDate] = true;
      }
    }

    var saved = saveToStorage();
    if (saved) notifyDataMutated('delete');
    return saved;
  }

  function stopRecurringRule(ruleId, currentMonthKey) {
    var rIdx = findRuleIndex(ruleId);
    if (rIdx === -1) return false;
    var rule = state.recurringRules[rIdx];
    var prevMonth = App.shiftMonthKey(currentMonthKey, -1);
    var stopEndDate = App.getLastDayOfMonthISO(prevMonth);
    if (stopEndDate < rule.startDate) {
      state.recurringRules.splice(rIdx, 1);
    } else {
      rule.endDate = stopEndDate;
      rule.endMonth = prevMonth;
    }
    // Clear recurring flag on all generated rows inside currentMonthKey, remove later months
    var nextExpenses = [];
    for (var i = 0; i < state.expenses.length; i++) {
      var item = state.expenses[i];
      if (item.recurringRuleId === ruleId && item.date.slice(0, 7) > currentMonthKey) {
        continue;
      }
      if (item.recurringRuleId === ruleId && item.date.slice(0, 7) === currentMonthKey) {
        item.isRecurring = false;
        item.recurringRuleId = null;
      }
      nextExpenses.push(item);
    }
    state.expenses = nextExpenses;
    var saved = saveToStorage();
    if (saved) notifyDataMutated('stop_rule');
    return saved;
  }

  function getRecurringRuleById(ruleId) {
    var idx = findRuleIndex(ruleId);
    return idx === -1 ? null : state.recurringRules[idx];
  }

  function getActiveRecurringRules(monthKey) {
    var out = [];
    var validMonth = Boolean(monthKey && App.isValidMonthKey(monthKey));
    var monthStart = validMonth ? (monthKey + '-01') : null;
    var monthEnd = validMonth ? App.getLastDayOfMonthISO(monthKey) : null;
    for (var i = 0; i < state.recurringRules.length; i++) {
      var r = state.recurringRules[i];
      if (monthEnd && r.startDate && r.startDate > monthEnd) continue;
      if (!r.endDate || !monthStart || r.endDate >= monthStart) {
        out.push(r);
      }
    }
    return out;
  }

  function getExpenseById(id) {
    var idx = findExpenseIndex(id);
    return idx === -1 ? null : state.expenses[idx];
  }

  function getEntriesForMonth(monthKey) {
    ensureMonthRecurring(monthKey);
    var out = [];
    for (var i = 0; i < state.expenses.length; i++) {
      if (state.expenses[i].date.slice(0, 7) === monthKey) {
        out.push(state.expenses[i]);
      }
    }
    return out;
  }

  function getExpensesForMonth(monthKey) {
    ensureMonthRecurring(monthKey);
    var out = [];
    for (var i = 0; i < state.expenses.length; i++) {
      var item = state.expenses[i];
      if (item.date.slice(0, 7) === monthKey && item.type !== 'income') {
        out.push(item);
      }
    }
    return out;
  }

  function getIncomesForMonth(monthKey) {
    ensureMonthRecurring(monthKey);
    var out = [];
    for (var i = 0; i < state.expenses.length; i++) {
      var item = state.expenses[i];
      if (item.date.slice(0, 7) === monthKey && item.type === 'income') {
        out.push(item);
      }
    }
    return out;
  }

  /* ---------- Opening Balance & Running Balance ---------- */
  function getOpeningBalance() {
    return roundMoney(state.openingBalance || 0);
  }

  function setOpeningBalance(amount) {
    var clean = roundMoney(amount);
    if (!isFinite(clean)) {
      throw new Error('الرصيد الابتدائي لازم يكون رقم صحيح');
    }
    state.openingBalance = clean;
    return saveToStorage();
  }

  function getBalanceData(monthKey) {
    ensureRecurringUpTo(monthKey);
    var lastDay = App.getLastDayOfMonthISO(monthKey);
    var incomeMonth = 0;
    var expenseMonth = 0;
    var cumIncome = 0;
    var cumExpense = 0;
    var hasAnyIncome = false;

    for (var i = 0; i < state.expenses.length; i++) {
      var entry = state.expenses[i];
      var isInc = entry.type === 'income';
      if (isInc) hasAnyIncome = true;
      if (entry.date <= lastDay) {
        if (isInc) {
          cumIncome += entry.amount;
          if (entry.date.slice(0, 7) === monthKey) incomeMonth += entry.amount;
        } else {
          cumExpense += entry.amount;
          if (entry.date.slice(0, 7) === monthKey) expenseMonth += entry.amount;
        }
      }
    }

    incomeMonth = roundMoney(incomeMonth);
    expenseMonth = roundMoney(expenseMonth);
    var netMonth = roundMoney(incomeMonth - expenseMonth);
    var opening = roundMoney(state.openingBalance || 0);
    var runningBalance = roundMoney(opening + cumIncome - cumExpense);

    return {
      monthKey: monthKey,
      openingBalance: opening,
      incomeMonth: incomeMonth,
      expenseMonth: expenseMonth,
      netMonth: netMonth,
      runningBalance: runningBalance,
      hasAnyIncome: hasAnyIncome
    };
  }

  /* ---------- Custom & Hidden Expense Categories ---------- */
  function getCustomCategories() {
    return state.customCategories.slice();
  }

  function getHiddenCategories() {
    return state.hiddenCategories.slice();
  }

  function getVisibleExpenseCategories() {
    var hiddenMap = {};
    for (var h = 0; h < state.hiddenCategories.length; h++) {
      hiddenMap[state.hiddenCategories[h]] = true;
    }
    var all = App.getAllExpenseCategories();
    var visible = [];
    for (var i = 0; i < all.length; i++) {
      if (!hiddenMap[all[i].id]) {
        visible.push(all[i]);
      }
    }
    return visible;
  }

  function addCustomCategory(label, color, tint) {
    var cleanLabel = String(label || '').trim().slice(0, 32);
    if (!cleanLabel) {
      throw new Error('اكتب اسم الفئة الأول.');
    }
    if (App.CATEGORY_MAP[cleanLabel]) {
      throw new Error('الفئة دي موجودة بالفعل في الفئات الأساسية.');
    }
    for (var i = 0; i < state.customCategories.length; i++) {
      if (state.customCategories[i].id === cleanLabel) {
        throw new Error('الفئة دي موجودة بالفعل، اختار اسم تاني.');
      }
    }
    var pal = App.CUSTOM_CATEGORY_PALETTE[state.customCategories.length % App.CUSTOM_CATEGORY_PALETTE.length];
    var created = {
      id: cleanLabel,
      label: cleanLabel,
      color: color || pal.color,
      tint: tint || pal.tint,
      icon: App.CUSTOM_CATEGORY_ICON
    };
    state.customCategories.push(created);
    App.setCustomCategories(state.customCategories);
    saveToStorage();
    return created;
  }

  function updateCustomCategory(oldId, newLabel, color, tint) {
    var cleanLabel = String(newLabel || '').trim().slice(0, 32);
    if (!cleanLabel) {
      throw new Error('اكتب اسم الفئة الأول.');
    }
    var idx = -1;
    for (var i = 0; i < state.customCategories.length; i++) {
      if (state.customCategories[i].id === oldId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) throw new Error('الفئة غير موجودة.');
    if (cleanLabel !== oldId) {
      if (App.CATEGORY_MAP[cleanLabel]) {
        throw new Error('الاسم ده موجود في الفئات الأساسية.');
      }
      for (var j = 0; j < state.customCategories.length; j++) {
        if (j !== idx && state.customCategories[j].id === cleanLabel) {
          throw new Error('الاسم ده مستخدم لفئة تانية بالفعل.');
        }
      }
    }

    var target = state.customCategories[idx];
    target.id = cleanLabel;
    target.label = cleanLabel;
    if (color) target.color = color;
    if (tint) target.tint = tint;

    if (cleanLabel !== oldId) {
      for (var e = 0; e < state.expenses.length; e++) {
        if (state.expenses[e].type !== 'income' && state.expenses[e].category === oldId) {
          state.expenses[e].category = cleanLabel;
        }
      }
      for (var r = 0; r < state.recurringRules.length; r++) {
        if (state.recurringRules[r].type !== 'income' && state.recurringRules[r].category === oldId) {
          state.recurringRules[r].category = cleanLabel;
        }
      }
      if (state.categoryBudgets && state.categoryBudgets.default && state.categoryBudgets.default[oldId]) {
        state.categoryBudgets.default[cleanLabel] = state.categoryBudgets.default[oldId];
        delete state.categoryBudgets.default[oldId];
      }
      if (state.categoryBudgets && state.categoryBudgets.months) {
        var mKeys = Object.keys(state.categoryBudgets.months);
        for (var m = 0; m < mKeys.length; m++) {
          var mm = state.categoryBudgets.months[mKeys[m]];
          if (mm && mm[oldId]) {
            mm[cleanLabel] = mm[oldId];
            delete mm[oldId];
          }
        }
      }
    }

    App.setCustomCategories(state.customCategories);
    return saveToStorage();
  }

  function deleteCustomCategory(catId) {
    var idx = -1;
    for (var i = 0; i < state.customCategories.length; i++) {
      if (state.customCategories[i].id === catId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return false;

    // Rewrite every expense entry & recurring rule using it to 'أخرى'
    for (var e = 0; e < state.expenses.length; e++) {
      if (state.expenses[e].type !== 'income' && state.expenses[e].category === catId) {
        state.expenses[e].category = 'أخرى';
      }
    }
    for (var r = 0; r < state.recurringRules.length; r++) {
      if (state.recurringRules[r].type !== 'income' && state.recurringRules[r].category === catId) {
        state.recurringRules[r].category = 'أخرى';
      }
    }
    // Remove its caps from categoryBudgets
    if (state.categoryBudgets && state.categoryBudgets.default && state.categoryBudgets.default[catId]) {
      delete state.categoryBudgets.default[catId];
    }
    if (state.categoryBudgets && state.categoryBudgets.months) {
      var mKeys = Object.keys(state.categoryBudgets.months);
      for (var m = 0; m < mKeys.length; m++) {
        var mk = mKeys[m];
        if (state.categoryBudgets.months[mk] && state.categoryBudgets.months[mk][catId]) {
          delete state.categoryBudgets.months[mk][catId];
          if (Object.keys(state.categoryBudgets.months[mk]).length === 0) {
            delete state.categoryBudgets.months[mk];
          }
        }
      }
    }

    state.customCategories.splice(idx, 1);
    App.setCustomCategories(state.customCategories);
    return saveToStorage();
  }

  function toggleHideCategory(catId) {
    if (!App.CATEGORY_MAP[catId]) return false;
    var idx = state.hiddenCategories.indexOf(catId);
    if (idx === -1) {
      state.hiddenCategories.push(catId);
    } else {
      state.hiddenCategories.splice(idx, 1);
    }
    return saveToStorage();
  }

  /* ---------- Monthly & Per-Category Budgets ---------- */
  function getBudgetForMonth(monthKey) {
    if (state.monthlyBudgets && state.monthlyBudgets[monthKey] > 0) {
      return { amount: state.monthlyBudgets[monthKey], scope: 'month' };
    }
    if (state.defaultBudget && state.defaultBudget > 0) {
      return { amount: state.defaultBudget, scope: 'default' };
    }
    return { amount: null, scope: 'none' };
  }

  function getBudgetForScope(scope, monthKey) {
    if (scope === 'month') {
      return (monthKey && state.monthlyBudgets && state.monthlyBudgets[monthKey] > 0)
        ? state.monthlyBudgets[monthKey]
        : null;
    }
    return (state.defaultBudget && state.defaultBudget > 0) ? state.defaultBudget : null;
  }

  function setBudget(amount, scope, monthKey) {
    var cleanAmt = roundMoney(amount);
    if (!isFinite(cleanAmt) || cleanAmt <= 0) {
      throw new Error('الميزانية لازم تكون رقم أكبر من صفر');
    }
    if (scope === 'month' && App.isValidMonthKey(monthKey)) {
      state.monthlyBudgets[monthKey] = cleanAmt;
    } else {
      state.defaultBudget = cleanAmt;
      if (monthKey && state.monthlyBudgets[monthKey]) {
        delete state.monthlyBudgets[monthKey];
      }
    }
    return saveToStorage();
  }

  function removeBudget(scope, monthKey) {
    if (scope === 'month' && monthKey && state.monthlyBudgets[monthKey]) {
      delete state.monthlyBudgets[monthKey];
    } else {
      state.defaultBudget = null;
      if (monthKey && state.monthlyBudgets[monthKey]) {
        delete state.monthlyBudgets[monthKey];
      }
    }
    return saveToStorage();
  }

  function getCategoryBudgetForMonth(monthKey, categoryId) {
    if (!state.categoryBudgets) return null;
    if (monthKey && state.categoryBudgets.months && state.categoryBudgets.months[monthKey] && state.categoryBudgets.months[monthKey][categoryId] > 0) {
      return state.categoryBudgets.months[monthKey][categoryId];
    }
    if (state.categoryBudgets.default && state.categoryBudgets.default[categoryId] > 0) {
      return state.categoryBudgets.default[categoryId];
    }
    return null;
  }

  function getCategoryBudgetsForScope(scope, monthKey) {
    var map = {};
    if (!state.categoryBudgets) return map;
    if (scope === 'month' && monthKey && state.categoryBudgets.months && state.categoryBudgets.months[monthKey]) {
      var mkKeys = Object.keys(state.categoryBudgets.months[monthKey]);
      for (var i = 0; i < mkKeys.length; i++) {
        map[mkKeys[i]] = state.categoryBudgets.months[monthKey][mkKeys[i]];
      }
      return map;
    }
    if (state.categoryBudgets.default) {
      var dKeys = Object.keys(state.categoryBudgets.default);
      for (var j = 0; j < dKeys.length; j++) {
        map[dKeys[j]] = state.categoryBudgets.default[dKeys[j]];
      }
    }
    return map;
  }

  function setCategoryBudgets(budgetMap, scope, monthKey) {
    if (!state.categoryBudgets) {
      state.categoryBudgets = { default: {}, months: {} };
    }
    var keys = Object.keys(budgetMap || {});
    if (scope === 'month' && App.isValidMonthKey(monthKey)) {
      if (!state.categoryBudgets.months[monthKey]) {
        state.categoryBudgets.months[monthKey] = {};
      }
      var targetMonth = state.categoryBudgets.months[monthKey];
      for (var i = 0; i < keys.length; i++) {
        var cid = keys[i];
        if (!App.isValidCategory(cid)) continue;
        var rawVal = budgetMap[cid];
        if (rawVal === null || rawVal === undefined || rawVal === '') {
          delete targetMonth[cid];
        } else {
          var val = roundMoney(rawVal);
          if (isFinite(val) && val > 0) {
            targetMonth[cid] = val;
          } else {
            delete targetMonth[cid];
          }
        }
      }
      if (Object.keys(targetMonth).length === 0) {
        delete state.categoryBudgets.months[monthKey];
      }
    } else {
      for (var j = 0; j < keys.length; j++) {
        var dCid = keys[j];
        if (!App.isValidCategory(dCid)) continue;
        var dRaw = budgetMap[dCid];
        if (dRaw === null || dRaw === undefined || dRaw === '') {
          delete state.categoryBudgets.default[dCid];
        } else {
          var dVal = roundMoney(dRaw);
          if (isFinite(dVal) && dVal > 0) {
            state.categoryBudgets.default[dCid] = dVal;
          } else {
            delete state.categoryBudgets.default[dCid];
          }
        }
        if (monthKey && state.categoryBudgets.months[monthKey] && state.categoryBudgets.months[monthKey][dCid]) {
          delete state.categoryBudgets.months[monthKey][dCid];
          if (Object.keys(state.categoryBudgets.months[monthKey]).length === 0) {
            delete state.categoryBudgets.months[monthKey];
          }
        }
      }
    }
    return saveToStorage();
  }

  /* ---------- Backup Metadata (non-mutating setters) ---------- */
  function getBackupMeta() {
    var b = state.backup || { lastExportAt: null, lastSnapshotAt: null, nudgeSnoozedUntil: null };
    return {
      lastExportAt: b.lastExportAt || null,
      lastSnapshotAt: b.lastSnapshotAt || null,
      nudgeSnoozedUntil: b.nudgeSnoozedUntil || null
    };
  }

  function setLastSnapshotAt(iso) {
    if (!state.backup) state.backup = { lastExportAt: null, lastSnapshotAt: null, nudgeSnoozedUntil: null };
    state.backup.lastSnapshotAt = iso || new Date().toISOString();
    try {
      root.localStorage.setItem(App.STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function setLastExportAt(iso) {
    if (!state.backup) state.backup = { lastExportAt: null, lastSnapshotAt: null, nudgeSnoozedUntil: null };
    state.backup.lastExportAt = iso || new Date().toISOString();
    state.backup.nudgeSnoozedUntil = null;
    return saveToStorage();
  }

  function snoozeBackupNudge(days) {
    if (!state.backup) state.backup = { lastExportAt: null, lastSnapshotAt: null, nudgeSnoozedUntil: null };
    var d = Number(days) > 0 ? Number(days) : 3;
    var until = new Date(Date.now() + d * 24 * 60 * 60 * 1000).toISOString();
    state.backup.nudgeSnoozedUntil = until;
    return saveToStorage();
  }

  /* ---------- Analytics & Reports ---------- */
  function getMonthAnalytics(monthKey) {
    var allItems = getEntriesForMonth(monthKey);
    var items = [];
    var incomeItems = [];
    var total = 0;
    var incomeTotal = 0;
    var catTotals = {};
    var catCounts = {};
    var incomeTotals = {};
    var incomeCounts = {};

    for (var i = 0; i < allItems.length; i++) {
      var entry = allItems[i];
      if (entry.type === 'income') {
        incomeItems.push(entry);
        incomeTotal += entry.amount;
        incomeTotals[entry.category] = (incomeTotals[entry.category] || 0) + entry.amount;
        incomeCounts[entry.category] = (incomeCounts[entry.category] || 0) + 1;
      } else {
        items.push(entry);
        total += entry.amount;
        catTotals[entry.category] = (catTotals[entry.category] || 0) + entry.amount;
        catCounts[entry.category] = (catCounts[entry.category] || 0) + 1;
      }
    }
    total = roundMoney(total);
    incomeTotal = roundMoney(incomeTotal);
    var net = roundMoney(incomeTotal - total);

    var currentMonth = App.getCurrentMonthKey();
    var avgDays = App.daysInMonth(monthKey);
    var avgHint = 'على ' + App.formatDaysCount(avgDays);
    if (monthKey === currentMonth) {
      avgDays = Math.max(1, new Date().getDate());
      avgHint = 'على ' + App.formatDaysCount(avgDays) + ' لحد النهاردة';
    }
    var dailyAverage = avgDays > 0 ? roundMoney(total / avgDays) : 0;

    var allExpenseCats = App.getAllExpenseCategories();
    var breakdown = [];
    var categoryBudgetAlerts = [];
    for (var c = 0; c < allExpenseCats.length; c++) {
      var meta = allExpenseCats[c];
      var amt = roundMoney(catTotals[meta.id] || 0);
      var cnt = catCounts[meta.id] || 0;
      var cap = getCategoryBudgetForMonth(monthKey, meta.id);
      if (amt > 0) {
        var capPct = (cap && cap > 0) ? Math.round((amt / cap) * 1000) / 10 : 0;
        var capStatus = !cap ? 'none' : (capPct > 100 ? 'danger' : (capPct > 80 ? 'warning' : 'safe'));
        var rowObj = {
          category: meta.id,
          meta: meta,
          amount: amt,
          count: cnt,
          percentage: total > 0 ? Math.round((amt / total) * 1000) / 10 : 0,
          budgetCap: cap,
          budgetPct: capPct,
          budgetRemaining: cap ? roundMoney(cap - amt) : null,
          budgetStatus: capStatus
        };
        breakdown.push(rowObj);
        if (cap && capPct > 80) {
          categoryBudgetAlerts.push(rowObj);
        }
      }
    }
    breakdown.sort(function (a, b) { return b.amount - a.amount; });
    categoryBudgetAlerts.sort(function (a, b) { return b.budgetPct - a.budgetPct; });

    var incomeBreakdown = [];
    for (var ic = 0; ic < App.INCOME_CATEGORIES.length; ic++) {
      var iMeta = App.INCOME_CATEGORIES[ic];
      var iAmt = roundMoney(incomeTotals[iMeta.id] || 0);
      var iCnt = incomeCounts[iMeta.id] || 0;
      if (iAmt > 0) {
        incomeBreakdown.push({
          category: iMeta.id,
          meta: iMeta,
          amount: iAmt,
          count: iCnt,
          percentage: incomeTotal > 0 ? Math.round((iAmt / incomeTotal) * 1000) / 10 : 0
        });
      }
    }
    incomeBreakdown.sort(function (a, b) { return b.amount - a.amount; });

    var budgetInfo = getBudgetForMonth(monthKey);
    var budgetPct = (budgetInfo.amount && budgetInfo.amount > 0)
      ? Math.round((total / budgetInfo.amount) * 1000) / 10
      : 0;

    return {
      monthKey: monthKey,
      items: items,
      allItems: allItems,
      incomeItems: incomeItems,
      total: total,
      count: items.length,
      income: incomeTotal,
      net: net,
      incomeBreakdown: incomeBreakdown,
      incomeCounts: incomeCounts,
      byType: {
        expense: { total: total, count: items.length },
        income: { total: incomeTotal, count: incomeItems.length }
      },
      dailyAverage: dailyAverage,
      avgDays: avgDays,
      avgHint: avgHint,
      catCounts: catCounts,
      breakdown: breakdown,
      categoryBudgetAlerts: categoryBudgetAlerts,
      budget: {
        amount: budgetInfo.amount,
        scope: budgetInfo.scope,
        percentage: budgetPct,
        remaining: budgetInfo.amount ? roundMoney(budgetInfo.amount - total) : null,
        status: !budgetInfo.amount ? 'none' : (budgetPct > 100 ? 'danger' : (budgetPct > 80 ? 'warning' : 'safe'))
      }
    };
  }

  function exportPayload() {
    return {
      app: 'Masroufi',
      version: App.SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: JSON.parse(JSON.stringify(state))
    };
  }

  function validateImportJson(rawText) {
    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      return { ok: false, error: 'الملف مش JSON سليم. اتأكد إنك اخترت ملف النسخة الاحتياطية الصح.' };
    }

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'محتوى الملف غير صالح للاستيراد.' };
    }

    var candidate = (parsed.data && typeof parsed.data === 'object') ? parsed.data : parsed;
    var hasValidShape = Array.isArray(candidate.expenses) || Array.isArray(candidate.recurringRules) || typeof candidate.defaultBudget === 'number' || (candidate.monthlyBudgets && typeof candidate.monthlyBudgets === 'object');
    if (!hasValidShape) {
      return { ok: false, error: 'الملف لا يحتوي على بيانات مصاريف متوافقة مع التطبيق.' };
    }

    // Run through migrateState(candidate, false) so v1 backups upgrade cleanly without touching masroufi_backup_pre_v2
    var migrated = migrateState(candidate, false);
    var sanitized = migrated.state;
    var hasCatBudgets = Boolean(
      (sanitized.categoryBudgets && Object.keys(sanitized.categoryBudgets.default || {}).length > 0) ||
      (sanitized.categoryBudgets && Object.keys(sanitized.categoryBudgets.months || {}).length > 0)
    );
    return {
      ok: true,
      data: sanitized,
      stats: {
        expensesCount: sanitized.expenses.length,
        recurringCount: sanitized.recurringRules.length,
        hasBudget: Boolean(sanitized.defaultBudget || Object.keys(sanitized.monthlyBudgets).length > 0 || hasCatBudgets)
      }
    };
  }

  function applyImport(sanitized, mode) {
    if (mode === 'merge') {
      // Merge custom categories first so merged entries recognize them
      var existingCatIds = {};
      for (var c0 = 0; c0 < state.customCategories.length; c0++) {
        existingCatIds[state.customCategories[c0].id] = true;
      }
      if (Array.isArray(sanitized.customCategories)) {
        for (var c1 = 0; c1 < sanitized.customCategories.length; c1++) {
          var cItem = sanitized.customCategories[c1];
          if (!existingCatIds[cItem.id] && !App.CATEGORY_MAP[cItem.id]) {
            state.customCategories.push(cItem);
            existingCatIds[cItem.id] = true;
          }
        }
      }
      App.setCustomCategories(state.customCategories);

      if (Array.isArray(sanitized.hiddenCategories)) {
        for (var h1 = 0; h1 < sanitized.hiddenCategories.length; h1++) {
          var hid = sanitized.hiddenCategories[h1];
          if (state.hiddenCategories.indexOf(hid) === -1 && App.CATEGORY_MAP[hid]) {
            state.hiddenCategories.push(hid);
          }
        }
      }

      var expIds = {};
      for (var i = 0; i < state.expenses.length; i++) expIds[state.expenses[i].id] = true;
      for (var j = 0; j < sanitized.expenses.length; j++) {
        var exp = sanitized.expenses[j];
        if (!expIds[exp.id]) {
          state.expenses.push(exp);
          expIds[exp.id] = true;
        }
      }

      var ruleIds = {};
      for (var r = 0; r < state.recurringRules.length; r++) ruleIds[state.recurringRules[r].id] = true;
      for (var s = 0; s < sanitized.recurringRules.length; s++) {
        var rule = sanitized.recurringRules[s];
        if (!ruleIds[rule.id]) {
          state.recurringRules.push(rule);
          ruleIds[rule.id] = true;
        }
      }

      var skipKeys = Object.keys(sanitized.skippedRecurring || {});
      for (var k = 0; k < skipKeys.length; k++) {
        state.skippedRecurring[skipKeys[k]] = true;
      }

      if (!state.defaultBudget && sanitized.defaultBudget) {
        state.defaultBudget = sanitized.defaultBudget;
      }
      var mbKeys = Object.keys(sanitized.monthlyBudgets || {});
      for (var m = 0; m < mbKeys.length; m++) {
        if (!state.monthlyBudgets[mbKeys[m]]) {
          state.monthlyBudgets[mbKeys[m]] = sanitized.monthlyBudgets[mbKeys[m]];
        }
      }

      if (!state.openingBalance && sanitized.openingBalance) {
        state.openingBalance = sanitized.openingBalance;
      }

      if (sanitized.categoryBudgets) {
        var defCats = Object.keys(sanitized.categoryBudgets.default || {});
        for (var dc = 0; dc < defCats.length; dc++) {
          if (!state.categoryBudgets.default[defCats[dc]]) {
            state.categoryBudgets.default[defCats[dc]] = sanitized.categoryBudgets.default[defCats[dc]];
          }
        }
        var monthCats = Object.keys(sanitized.categoryBudgets.months || {});
        for (var mc = 0; mc < monthCats.length; mc++) {
          var mKey = monthCats[mc];
          if (!state.categoryBudgets.months[mKey]) {
            state.categoryBudgets.months[mKey] = {};
          }
          var innerKeys = Object.keys(sanitized.categoryBudgets.months[mKey] || {});
          for (var ik = 0; ik < innerKeys.length; ik++) {
            if (!state.categoryBudgets.months[mKey][innerKeys[ik]]) {
              state.categoryBudgets.months[mKey][innerKeys[ik]] = sanitized.categoryBudgets.months[mKey][innerKeys[ik]];
            }
          }
        }
      }
    } else {
      state = sanitizeStateObject(sanitized);
      App.setCustomCategories(state.customCategories);
    }
    return saveToStorage();
  }

  function clearAll() {
    state = createEmptyState();
    App.setCustomCategories([]);
    return saveToStorage();
  }

  function getAllExpenses() {
    return state.expenses.slice();
  }

  function isSkippedRecurring(ruleId, dateOrMonthKey) {
    if (state.skippedRecurring[ruleId + ':' + dateOrMonthKey]) return true;
    if (App.isValidMonthKey(dateOrMonthKey)) {
      var prefix = ruleId + ':' + dateOrMonthKey + '-';
      var keys = Object.keys(state.skippedRecurring);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf(prefix) === 0 && state.skippedRecurring[keys[i]]) return true;
      }
    }
    return false;
  }

  function sumByTypeInMonthReadOnly(monthKey, targetType) {
    var total = 0;
    for (var i = 0; i < state.expenses.length; i++) {
      var entry = state.expenses[i];
      if (entry.date.slice(0, 7) !== monthKey) continue;
      var entryType = entry.type === 'income' ? 'income' : 'expense';
      if (entryType === targetType) {
        total += entry.amount;
      }
    }
    return roundMoney(total);
  }

  function getReportsData(monthKey) {
    var items = getExpensesForMonth(monthKey);
    var currentTotal = 0;
    for (var i = 0; i < items.length; i++) currentTotal += items[i].amount;
    currentTotal = roundMoney(currentTotal);

    // Last 6 months ending at monthKey (chronological oldest -> selectedMonth)
    var sixMonths = [];
    for (var offset = -5; offset <= 0; offset++) {
      var mk = App.shiftMonthKey(monthKey, offset);
      var parsed = App.parseMonthKey(mk);
      var mTotal = (mk === monthKey) ? currentTotal : sumByTypeInMonthReadOnly(mk, 'expense');
      var mIncome = sumByTypeInMonthReadOnly(mk, 'income');
      sixMonths.push({
        monthKey: mk,
        shortLabel: App.MONTH_NAMES[parsed.month - 1],
        fullLabel: App.formatMonthLabel(mk),
        total: mTotal,
        expenseTotal: mTotal,
        incomeTotal: mIncome,
        isSelected: mk === monthKey
      });
    }

    // This month vs last month (expense-only)
    var prevMonthKey = App.shiftMonthKey(monthKey, -1);
    var prevTotal = sumByTypeInMonthReadOnly(prevMonthKey, 'expense');
    var diff = roundMoney(currentTotal - prevTotal);
    var pctChange = prevTotal > 0 ? Math.round((diff / prevTotal) * 1000) / 10 : null;

    // Top 5 expenses of the month (expense-only)
    var sortedByAmt = items.slice().sort(function (a, b) {
      return (b.amount - a.amount) || b.date.localeCompare(a.date);
    });
    var topExpenses = [];
    var topLimit = Math.min(5, sortedByAmt.length);
    for (var t = 0; t < topLimit; t++) {
      var exp = sortedByAmt[t];
      topExpenses.push({
        expense: exp,
        meta: App.getCategoryMeta(exp.category),
        sharePct: currentTotal > 0 ? Math.round((exp.amount / currentTotal) * 1000) / 10 : 0
      });
    }

    // Daily spending for the selected month (expense-only)
    var totalDays = App.daysInMonth(monthKey);
    var dailySpending = [];
    var dayMap = {};
    for (var d = 1; d <= totalDays; d++) {
      var entry = { day: d, date: monthKey + '-' + App.pad2(d), total: 0, count: 0 };
      dailySpending.push(entry);
      dayMap[d] = entry;
    }
    for (var j = 0; j < items.length; j++) {
      var dayNum = Number(items[j].date.slice(8, 10));
      if (dayMap[dayNum]) {
        dayMap[dayNum].total = roundMoney(dayMap[dayNum].total + items[j].amount);
        dayMap[dayNum].count += 1;
      }
    }
    var peakDay = null;
    var activeDays = 0;
    for (var p = 0; p < dailySpending.length; p++) {
      if (dailySpending[p].total > 0) {
        activeDays++;
        if (!peakDay || dailySpending[p].total > peakDay.total) {
          peakDay = dailySpending[p];
        }
      }
    }

    var balanceData = getBalanceData(monthKey);

    return {
      monthKey: monthKey,
      currentTotal: currentTotal,
      sixMonths: sixMonths,
      balance: balanceData,
      comparison: {
        currentTotal: currentTotal,
        prevTotal: prevTotal,
        prevMonthKey: prevMonthKey,
        prevLabel: App.formatMonthLabel(prevMonthKey),
        diff: diff,
        pctChange: pctChange
      },
      topExpenses: topExpenses,
      dailySpending: dailySpending,
      peakDay: peakDay,
      activeDays: activeDays,
      totalDays: totalDays
    };
  }

  function getStorageStats() {
    var rawSize = 0;
    try {
      rawSize = (root.localStorage.getItem(App.STORAGE_KEY) || '').length * 2;
    } catch (e) {
      rawSize = 0;
    }
    return {
      totalExpenses: state.expenses.length,
      activeRecurring: getActiveRecurringRules(App.getCurrentMonthKey()).length,
      sizeKB: Math.max(0.1, Math.round((rawSize / 1024) * 10) / 10)
    };
  }

  loadFromStorage();

  App.Store = {
    reload: loadFromStorage,
    onSaveError: onSaveError,
    onDataMutated: onDataMutated,
    wasLastSaveOk: wasLastSaveOk,
    ensureRecurringUpTo: ensureRecurringUpTo,
    ensureMonthRecurring: ensureMonthRecurring,
    addExpense: addExpense,
    updateExpense: updateExpense,
    deleteExpense: deleteExpense,
    stopRecurringRule: stopRecurringRule,
    getRecurringRuleById: getRecurringRuleById,
    getActiveRecurringRules: getActiveRecurringRules,
    getExpenseById: getExpenseById,
    getEntriesForMonth: getEntriesForMonth,
    getExpensesForMonth: getExpensesForMonth,
    getIncomesForMonth: getIncomesForMonth,
    getAllExpenses: getAllExpenses,
    isSkippedRecurring: isSkippedRecurring,
    getOpeningBalance: getOpeningBalance,
    setOpeningBalance: setOpeningBalance,
    getBalanceData: getBalanceData,
    getCustomCategories: getCustomCategories,
    getHiddenCategories: getHiddenCategories,
    getVisibleExpenseCategories: getVisibleExpenseCategories,
    addCustomCategory: addCustomCategory,
    updateCustomCategory: updateCustomCategory,
    deleteCustomCategory: deleteCustomCategory,
    toggleHideCategory: toggleHideCategory,
    getBudgetForMonth: getBudgetForMonth,
    getBudgetForScope: getBudgetForScope,
    setBudget: setBudget,
    removeBudget: removeBudget,
    getCategoryBudgetForMonth: getCategoryBudgetForMonth,
    getCategoryBudgetsForScope: getCategoryBudgetsForScope,
    setCategoryBudgets: setCategoryBudgets,
    getBackupMeta: getBackupMeta,
    setLastSnapshotAt: setLastSnapshotAt,
    setLastExportAt: setLastExportAt,
    snoozeBackupNudge: snoozeBackupNudge,
    getMonthAnalytics: getMonthAnalytics,
    getReportsData: getReportsData,
    exportPayload: exportPayload,
    validateImportJson: validateImportJson,
    applyImport: applyImport,
    clearAll: clearAll,
    getStorageStats: getStorageStats
  };
})(window);
