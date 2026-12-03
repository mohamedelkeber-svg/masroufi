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
      monthlyBudgets: {}
    };
  }

  function roundMoney(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function sanitizeExpense(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var amount = roundMoney(raw.amount);
    if (!isFinite(amount) || amount <= 0) return null;
    var date = typeof raw.date === 'string' ? raw.date.trim() : '';
    if (!App.isValidISODate(date)) return null;
    var category = App.isValidCategory(raw.category) ? raw.category : 'أخرى';
    var note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
    var id = (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : App.createId('exp');
    var recurringRuleId = (typeof raw.recurringRuleId === 'string' && raw.recurringRuleId.trim()) ? raw.recurringRuleId.trim() : null;
    return {
      id: id,
      amount: amount,
      category: category,
      date: date,
      note: note,
      isRecurring: Boolean(raw.isRecurring && recurringRuleId),
      recurringRuleId: recurringRuleId,
      createdAt: (typeof raw.createdAt === 'string' && raw.createdAt) ? raw.createdAt : new Date().toISOString()
    };
  }

  function sanitizeRule(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var amount = roundMoney(raw.amount);
    if (!isFinite(amount) || amount <= 0) return null;
    var startMonth = typeof raw.startMonth === 'string' ? raw.startMonth.trim() : '';
    if (!App.isValidMonthKey(startMonth)) return null;
    var endMonth = (typeof raw.endMonth === 'string' && App.isValidMonthKey(raw.endMonth.trim())) ? raw.endMonth.trim() : null;
    if (endMonth && endMonth < startMonth) return null;
    var dayOfMonth = Math.max(1, Math.min(31, Math.round(Number(raw.dayOfMonth) || 1)));
    var category = App.isValidCategory(raw.category) ? raw.category : 'أخرى';
    var note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
    var id = (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : App.createId('rec');
    return {
      id: id,
      amount: amount,
      category: category,
      dayOfMonth: dayOfMonth,
      startMonth: startMonth,
      endMonth: endMonth,
      note: note,
      createdAt: (typeof raw.createdAt === 'string' && raw.createdAt) ? raw.createdAt : new Date().toISOString()
    };
  }

  function sanitizeStateObject(raw) {
    var clean = createEmptyState();
    if (!raw || typeof raw !== 'object') return clean;

    var seenExp = {};
    if (Array.isArray(raw.expenses)) {
      for (var i = 0; i < raw.expenses.length; i++) {
        var exp = sanitizeExpense(raw.expenses[i]);
        if (exp && !seenExp[exp.id]) {
          seenExp[exp.id] = true;
          clean.expenses.push(exp);
        }
      }
    }

    var seenRule = {};
    if (Array.isArray(raw.recurringRules)) {
      for (var j = 0; j < raw.recurringRules.length; j++) {
        var rule = sanitizeRule(raw.recurringRules[j]);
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

    return clean;
  }

  var state = createEmptyState();
  var lastSaveOk = true;
  var saveErrorHandler = null;

  function loadFromStorage() {
    try {
      var rawText = root.localStorage.getItem(App.STORAGE_KEY);
      if (!rawText) {
        state = createEmptyState();
        return;
      }
      var parsed = JSON.parse(rawText);
      state = sanitizeStateObject(parsed);
    } catch (e) {
      state = createEmptyState();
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

  function ensureMonthRecurring(monthKey) {
    if (!App.isValidMonthKey(monthKey)) return 0;
    // Never generate or persist recurring items for future months while browsing
    var currentMonth = App.getCurrentMonthKey();
    if (monthKey > currentMonth) return 0;

    var created = 0;

    for (var r = 0; r < state.recurringRules.length; r++) {
      var rule = state.recurringRules[r];
      if (monthKey < rule.startMonth) continue;
      if (rule.endMonth && monthKey > rule.endMonth) continue;

      var skipKey = rule.id + ':' + monthKey;
      if (state.skippedRecurring[skipKey]) continue;

      var exists = false;
      for (var e = 0; e < state.expenses.length; e++) {
        var exp = state.expenses[e];
        if (exp.recurringRuleId === rule.id && exp.date.slice(0, 7) === monthKey) {
          exists = true;
          break;
        }
      }

      if (!exists) {
        state.expenses.push({
          id: App.createId('exp'),
          amount: rule.amount,
          category: rule.category,
          date: App.clampDayToMonth(monthKey, rule.dayOfMonth),
          note: rule.note,
          isRecurring: true,
          recurringRuleId: rule.id,
          createdAt: new Date().toISOString()
        });
        created++;
      }
    }

    if (created > 0) {
      if (!saveToStorage()) return 0;
    }
    return created;
  }

  function addExpense(input) {
    var amount = roundMoney(input.amount);
    if (!isFinite(amount) || amount <= 0) {
      throw new Error('المبلغ لازم يكون رقم أكبر من صفر');
    }
    if (!App.isValidISODate(input.date)) {
      throw new Error('التاريخ غير صحيح');
    }
    var category = App.isValidCategory(input.category) ? input.category : 'أخرى';
    var note = String(input.note || '').trim().slice(0, 120);
    var isRecurring = Boolean(input.isRecurring);
    var recurringRuleId = null;

    if (isRecurring) {
      var monthKey = input.date.slice(0, 7);
      var dayNum = Number(input.date.slice(8, 10));
      var rule = {
        id: App.createId('rec'),
        amount: amount,
        category: category,
        dayOfMonth: dayNum,
        startMonth: monthKey,
        endMonth: null,
        note: note,
        createdAt: new Date().toISOString()
      };
      state.recurringRules.push(rule);
      recurringRuleId = rule.id;
    }

    var expense = {
      id: App.createId('exp'),
      amount: amount,
      category: category,
      date: input.date,
      note: note,
      isRecurring: isRecurring,
      recurringRuleId: recurringRuleId,
      createdAt: new Date().toISOString()
    };

    state.expenses.push(expense);
    saveToStorage();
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
    var oldMonth = existing.date.slice(0, 7);
    var newMonth = input.date.slice(0, 7);
    var newDay = Number(input.date.slice(8, 10));
    var category = App.isValidCategory(input.category) ? input.category : 'أخرى';
    var note = String(input.note || '').trim().slice(0, 120);
    var wantRecurring = Boolean(input.isRecurring);

    existing.amount = amount;
    existing.category = category;
    existing.date = input.date;
    existing.note = note;

    if (existing.recurringRuleId && newMonth !== oldMonth) {
      // Bug 3a fix: prevent recreating the moved recurring item in its old month
      state.skippedRecurring[existing.recurringRuleId + ':' + oldMonth] = true;
    }

    if (existing.recurringRuleId && wantRecurring) {
      if (newMonth !== oldMonth && state.skippedRecurring[existing.recurringRuleId + ':' + newMonth]) {
        delete state.skippedRecurring[existing.recurringRuleId + ':' + newMonth];
      }
      var rIdx = findRuleIndex(existing.recurringRuleId);
      if (rIdx !== -1) {
        var rule = state.recurringRules[rIdx];
        rule.amount = amount;
        rule.category = category;
        rule.note = note;
        rule.dayOfMonth = newDay;
        if (newMonth < rule.startMonth) {
          rule.startMonth = newMonth;
        }
        if (rule.endMonth && newMonth > rule.endMonth) {
          rule.endMonth = null;
        }
      }
      // Keep any already-materialized future months aligned with updated recurring rule
      for (var f = 0; f < state.expenses.length; f++) {
        var fut = state.expenses[f];
        var futMonth = fut.date.slice(0, 7);
        if (fut.id !== existing.id && fut.recurringRuleId === existing.recurringRuleId && futMonth > newMonth) {
          fut.amount = amount;
          fut.category = category;
          fut.note = note;
          fut.date = App.clampDayToMonth(futMonth, newDay);
        }
      }
      existing.isRecurring = true;
    } else if (existing.recurringRuleId && !wantRecurring) {
      var prevMonth = App.shiftMonthKey(oldMonth, -1);
      var removedRuleId = existing.recurringRuleId;
      var oldRuleIdx = findRuleIndex(removedRuleId);
      if (oldRuleIdx !== -1) {
        var oldRule = state.recurringRules[oldRuleIdx];
        if (prevMonth < oldRule.startMonth) {
          state.recurringRules.splice(oldRuleIdx, 1);
        } else {
          oldRule.endMonth = prevMonth;
        }
      }
      existing.isRecurring = false;
      existing.recurringRuleId = null;
      // Remove any already-materialized future instances of the stopped rule
      var remaining = [];
      for (var u = 0; u < state.expenses.length; u++) {
        var cur = state.expenses[u];
        if (cur.recurringRuleId === removedRuleId && cur.date.slice(0, 7) > oldMonth) {
          continue;
        }
        remaining.push(cur);
      }
      state.expenses = remaining;
    } else if (!existing.recurringRuleId && wantRecurring) {
      var createdRule = {
        id: App.createId('rec'),
        amount: amount,
        category: category,
        dayOfMonth: newDay,
        startMonth: newMonth,
        endMonth: null,
        note: note,
        createdAt: new Date().toISOString()
      };
      state.recurringRules.push(createdRule);
      existing.isRecurring = true;
      existing.recurringRuleId = createdRule.id;
    } else {
      existing.isRecurring = false;
      existing.recurringRuleId = null;
    }

    saveToStorage();
    return existing;
  }

  function deleteExpense(id, mode) {
    var idx = findExpenseIndex(id);
    if (idx === -1) return false;

    var exp = state.expenses[idx];
    var expMonth = exp.date.slice(0, 7);
    var ruleId = exp.recurringRuleId;

    state.expenses.splice(idx, 1);

    if (ruleId) {
      if (mode === 'stop_recurring') {
        var prevMonth = App.shiftMonthKey(expMonth, -1);
        var rIdx = findRuleIndex(ruleId);
        if (rIdx !== -1) {
          if (prevMonth < state.recurringRules[rIdx].startMonth) {
            state.recurringRules.splice(rIdx, 1);
          } else {
            state.recurringRules[rIdx].endMonth = prevMonth;
          }
        }
        // Also remove any already-materialized future instances of this rule
        var kept = [];
        for (var i = 0; i < state.expenses.length; i++) {
          var item = state.expenses[i];
          if (item.recurringRuleId === ruleId && item.date.slice(0, 7) > expMonth) {
            continue;
          }
          kept.push(item);
        }
        state.expenses = kept;
      } else {
        state.skippedRecurring[ruleId + ':' + expMonth] = true;
      }
    }

    return saveToStorage();
  }

  function stopRecurringRule(ruleId, currentMonthKey) {
    var rIdx = findRuleIndex(ruleId);
    if (rIdx === -1) return false;
    var rule = state.recurringRules[rIdx];
    var stopAfter = App.shiftMonthKey(currentMonthKey, -1);
    if (stopAfter < rule.startMonth) {
      state.recurringRules.splice(rIdx, 1);
    } else {
      rule.endMonth = stopAfter;
    }
    // Clear recurring flag on future materialized expenses & remove future ones strictly after currentMonthKey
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
    return saveToStorage();
  }

  function getActiveRecurringRules(monthKey) {
    var out = [];
    for (var i = 0; i < state.recurringRules.length; i++) {
      var r = state.recurringRules[i];
      if (!r.endMonth || !monthKey || monthKey <= r.endMonth) {
        out.push(r);
      }
    }
    return out;
  }

  function getExpenseById(id) {
    var idx = findExpenseIndex(id);
    return idx === -1 ? null : state.expenses[idx];
  }

  function getExpensesForMonth(monthKey) {
    ensureMonthRecurring(monthKey);
    var out = [];
    for (var i = 0; i < state.expenses.length; i++) {
      if (state.expenses[i].date.slice(0, 7) === monthKey) {
        out.push(state.expenses[i]);
      }
    }
    return out;
  }

  function getBudgetForMonth(monthKey) {
    if (state.monthlyBudgets && state.monthlyBudgets[monthKey] > 0) {
      return { amount: state.monthlyBudgets[monthKey], scope: 'month' };
    }
    if (state.defaultBudget && state.defaultBudget > 0) {
      return { amount: state.defaultBudget, scope: 'default' };
    }
    return { amount: null, scope: 'none' };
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

  function getMonthAnalytics(monthKey) {
    var items = getExpensesForMonth(monthKey);
    var total = 0;
    var catTotals = {};
    var catCounts = {};

    for (var i = 0; i < items.length; i++) {
      var exp = items[i];
      total += exp.amount;
      catTotals[exp.category] = (catTotals[exp.category] || 0) + exp.amount;
      catCounts[exp.category] = (catCounts[exp.category] || 0) + 1;
    }
    total = roundMoney(total);

    var currentMonth = App.getCurrentMonthKey();
    var avgDays = App.daysInMonth(monthKey);
    var avgHint = 'على ' + App.formatDaysCount(avgDays);
    if (monthKey === currentMonth) {
      avgDays = Math.max(1, new Date().getDate());
      avgHint = 'على ' + App.formatDaysCount(avgDays) + ' لحد النهاردة';
    }
    var dailyAverage = avgDays > 0 ? roundMoney(total / avgDays) : 0;

    var breakdown = [];
    for (var c = 0; c < App.CATEGORIES.length; c++) {
      var meta = App.CATEGORIES[c];
      var amt = roundMoney(catTotals[meta.id] || 0);
      var cnt = catCounts[meta.id] || 0;
      if (amt > 0) {
        breakdown.push({
          category: meta.id,
          meta: meta,
          amount: amt,
          count: cnt,
          percentage: total > 0 ? Math.round((amt / total) * 1000) / 10 : 0
        });
      }
    }
    breakdown.sort(function (a, b) { return b.amount - a.amount; });

    var budgetInfo = getBudgetForMonth(monthKey);
    var budgetPct = (budgetInfo.amount && budgetInfo.amount > 0)
      ? Math.round((total / budgetInfo.amount) * 1000) / 10
      : 0;

    return {
      monthKey: monthKey,
      items: items,
      total: total,
      count: items.length,
      dailyAverage: dailyAverage,
      avgDays: avgDays,
      avgHint: avgHint,
      catCounts: catCounts,
      breakdown: breakdown,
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

    var sanitized = sanitizeStateObject(candidate);
    return {
      ok: true,
      data: sanitized,
      stats: {
        expensesCount: sanitized.expenses.length,
        recurringCount: sanitized.recurringRules.length,
        hasBudget: Boolean(sanitized.defaultBudget || Object.keys(sanitized.monthlyBudgets).length > 0)
      }
    };
  }

  function applyImport(sanitized, mode) {
    if (mode === 'merge') {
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

      var skipKeys = Object.keys(sanitized.skippedRecurring);
      for (var k = 0; k < skipKeys.length; k++) {
        state.skippedRecurring[skipKeys[k]] = true;
      }

      if (!state.defaultBudget && sanitized.defaultBudget) {
        state.defaultBudget = sanitized.defaultBudget;
      }
      var mbKeys = Object.keys(sanitized.monthlyBudgets);
      for (var m = 0; m < mbKeys.length; m++) {
        if (!state.monthlyBudgets[mbKeys[m]]) {
          state.monthlyBudgets[mbKeys[m]] = sanitized.monthlyBudgets[mbKeys[m]];
        }
      }
    } else {
      state = sanitizeStateObject(sanitized);
    }
    return saveToStorage();
  }

  function clearAll() {
    state = createEmptyState();
    return saveToStorage();
  }

  function getAllExpenses() {
    return state.expenses.slice();
  }

  function isSkippedRecurring(ruleId, monthKey) {
    return Boolean(state.skippedRecurring[ruleId + ':' + monthKey]);
  }

  function sumExpensesInMonthReadOnly(monthKey) {
    var total = 0;
    for (var i = 0; i < state.expenses.length; i++) {
      if (state.expenses[i].date.slice(0, 7) === monthKey) {
        total += state.expenses[i].amount;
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
      var mTotal = (mk === monthKey) ? currentTotal : sumExpensesInMonthReadOnly(mk);
      sixMonths.push({
        monthKey: mk,
        shortLabel: App.MONTH_NAMES[parsed.month - 1],
        fullLabel: App.formatMonthLabel(mk),
        total: mTotal,
        isSelected: mk === monthKey
      });
    }

    // This month vs last month
    var prevMonthKey = App.shiftMonthKey(monthKey, -1);
    var prevTotal = sumExpensesInMonthReadOnly(prevMonthKey);
    var diff = roundMoney(currentTotal - prevTotal);
    var pctChange = prevTotal > 0 ? Math.round((diff / prevTotal) * 1000) / 10 : null;

    // Top 5 expenses of the month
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

    // Daily spending for the selected month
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

    return {
      monthKey: monthKey,
      currentTotal: currentTotal,
      sixMonths: sixMonths,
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
    wasLastSaveOk: wasLastSaveOk,
    ensureMonthRecurring: ensureMonthRecurring,
    addExpense: addExpense,
    updateExpense: updateExpense,
    deleteExpense: deleteExpense,
    stopRecurringRule: stopRecurringRule,
    getActiveRecurringRules: getActiveRecurringRules,
    getExpenseById: getExpenseById,
    getExpensesForMonth: getExpensesForMonth,
    getAllExpenses: getAllExpenses,
    isSkippedRecurring: isSkippedRecurring,
    getBudgetForMonth: getBudgetForMonth,
    setBudget: setBudget,
    removeBudget: removeBudget,
    getMonthAnalytics: getMonthAnalytics,
    getReportsData: getReportsData,
    exportPayload: exportPayload,
    validateImportJson: validateImportJson,
    applyImport: applyImport,
    clearAll: clearAll,
    getStorageStats: getStorageStats
  };
})(window);
