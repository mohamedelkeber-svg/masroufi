/* =========================================================
   Masroufi — Main SPA Controller & UI Rendering
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi;
  var Store = App.Store;
  var Parser = App.Parser;
  var Charts = App.Charts;
  var Backup = App.Backup;

  var STORAGE_FAIL_MSG = 'التخزين فشل، بياناتك مش اتحفظت. صدّر نسخة احتياطية';
  var DEFAULT_LAYOUT_ORDER = ['hero', 'balance', 'budget', 'breakdown', 'list'];
  var LAYOUT_CARD_LABELS = {
    hero: 'إجمالي مصاريف الشهر',
    balance: 'الرصيد التراكمي',
    budget: 'ميزانية الشهر',
    breakdown: 'توزيع المصاريف حسب الفئة',
    list: 'مصاريف ودخل الشهر'
  };
  var LAYOUT_CARD_IDS = {
    hero: 'cardHero',
    balance: 'cardBalance',
    budget: 'cardBudget',
    breakdown: 'cardBreakdown',
    list: 'cardList'
  };

  var ui = {
    selectedMonth: App.getCurrentMonthKey(),
    typeFilter: 'all',
    selectedCategoryFilter: null, // { type: 'expense' | 'income', category: string } | null
    searchQuery: '',
    sortBy: 'date_desc',
    chartMode: 'donut',
    activeView: 'overview',
    pendingImportData: null,
    activeModalId: null,
    speechRecognition: null,
    isListening: false,
    entryModalType: 'expense',
    entryModalFrequency: 'monthly',
    customCatPaletteIdx: 0,
    snapshotsExpanded: false,
    lastExportedFile: null,
    layoutOrder: DEFAULT_LAYOUT_ORDER.slice(),
    confirmCancelHandler: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function safeColor(val, fallback) {
    if (App.isSafeCssColor && App.isSafeCssColor(val)) {
      return val.trim();
    }
    return fallback || '#64748B';
  }

  function ensureBackGuard() {
    if (!root.history || typeof root.history.pushState !== 'function') return;
    try {
      if (!root.history.state || !root.history.state.masroufiGuard) {
        root.history.pushState({ masroufiGuard: true }, '');
      }
    } catch (e) {}
  }

  /* ---------- Toast Notifications ---------- */
  function clearAllToasts() {
    var container = $('toastContainer');
    if (container) container.innerHTML = '';
  }

  function showToast(message, type, durationMs) {
    var container = $('toastContainer');
    if (!container) return;
    var toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' is-' + type : '');
    toast.textContent = message;
    container.appendChild(toast);
    var delay = durationMs || 3000;
    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }, delay);
  }

  function showStorageErrorToast() {
    showToast(STORAGE_FAIL_MSG, 'error', 3000);
  }

  /* ---------- Interactive Quick-Save Toast (Undo + 1-Tap Category Chips) ---------- */
  function showQuickSaveToast(expense) {
    var container = $('toastContainer');
    if (!container) return;

    // Remove any previous smart toast so they don't pile up
    var oldSmart = container.querySelectorAll('.toast-smart');
    for (var o = 0; o < oldSmart.length; o++) {
      if (oldSmart[o].parentNode) oldSmart[o].parentNode.removeChild(oldSmart[o]);
    }

    var currentExpId = expense.id;
    var currentCategory = expense.category;
    var entryType = expense.type === 'income' ? 'income' : 'expense';
    var toast = document.createElement('div');
    toast.className = 'toast toast-smart';

    var timerId = null;
    function dismissToast() {
      if (timerId) clearTimeout(timerId);
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }

    function scheduleDismiss() {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(dismissToast, 6000);
    }

    function buildSummaryText() {
      var expNow = Store.getExpenseById(currentExpId) || expense;
      var notePart = expNow.note ? (' — ' + expNow.note) : '';
      var recPart = '';
      if (expNow.isRecurring) {
        var linkedRule = expNow.recurringRuleId ? Store.getRecurringRuleById(expNow.recurringRuleId) : null;
        recPart = ' (' + App.formatRecurringShortTag(linkedRule ? linkedRule.frequency : 'monthly') + ')';
      }
      var prefix = entryType === 'income' ? 'اتضاف دخل: ' : 'اتضاف: ';
      return prefix + App.formatEGP(expNow.amount) + ' • ' + currentCategory + notePart + recPart;
    }

    var topRow = document.createElement('div');
    topRow.className = 'toast-smart-top';

    var msgSpan = document.createElement('span');
    msgSpan.className = 'toast-smart-msg';
    msgSpan.textContent = buildSummaryText();

    var actionsWrap = document.createElement('div');
    actionsWrap.className = 'toast-smart-actions';

    var undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo-btn';
    undoBtn.textContent = 'تراجع';
    undoBtn.addEventListener('click', function () {
      var expLatest = Store.getExpenseById(currentExpId);
      if (expLatest) {
        var mode = expLatest.isRecurring ? 'stop_recurring' : 'single';
        var ok = Store.deleteExpense(currentExpId, mode);
        dismissToast();
        renderAll();
        if (ok) showToast(entryType === 'income' ? 'تم التراجع عن إضافة الدخل' : 'تم التراجع عن إضافة المصروف', 'warning');
      } else {
        dismissToast();
      }
    });

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close-btn';
    closeBtn.setAttribute('aria-label', 'إغلاق');
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', dismissToast);

    actionsWrap.appendChild(undoBtn);
    actionsWrap.appendChild(closeBtn);
    topRow.appendChild(msgSpan);
    topRow.appendChild(actionsWrap);

    var chipCats = entryType === 'income'
      ? App.INCOME_CATEGORIES
      : Store.getVisibleExpenseCategories();

    var catRow = document.createElement('div');
    catRow.className = 'toast-cat-row';
    for (var i = 0; i < chipCats.length; i++) {
      (function (cat) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'toast-cat-chip' + (cat.id === currentCategory ? ' active' : '');
        chip.setAttribute('data-cat', cat.id);
        chip.textContent = cat.label;
        chip.addEventListener('click', function () {
          var expLatest = Store.getExpenseById(currentExpId);
          if (!expLatest || expLatest.category === cat.id) {
            scheduleDismiss();
            return;
          }
          Store.updateExpense(currentExpId, {
            type: expLatest.type,
            amount: expLatest.amount,
            category: cat.id,
            date: expLatest.date,
            note: expLatest.note,
            isRecurring: expLatest.isRecurring
          });
          if (!Store.wasLastSaveOk()) {
            dismissToast();
            renderAll();
            return;
          }
          currentCategory = cat.id;
          msgSpan.textContent = buildSummaryText();
          var allChips = catRow.querySelectorAll('.toast-cat-chip');
          for (var c = 0; c < allChips.length; c++) {
            allChips[c].className = 'toast-cat-chip' + (allChips[c].getAttribute('data-cat') === cat.id ? ' active' : '');
          }
          renderAll();
          scheduleDismiss();
        });
        catRow.appendChild(chip);
      })(chipCats[i]);
    }

    toast.appendChild(topRow);
    toast.appendChild(catRow);
    container.appendChild(toast);
    scheduleDismiss();
  }

  /* ---------- Smart One-Line Quick Entry & Speech Recognition ---------- */
  function submitQuickEntry(rawText) {
    var errEl = $('quickEntryError');
    var parsed = Parser.parseExpenseLine(rawText, {
      todayISO: App.getLocalTodayISO(),
      history: Store.getAllExpenses()
    });

    if (!parsed.ok) {
      errEl.textContent = parsed.error;
      errEl.hidden = false;
      return false;
    }

    errEl.hidden = true;
    try {
      var savedExp = Store.addExpense({
        type: parsed.type,
        amount: parsed.amount,
        category: parsed.category,
        date: parsed.date,
        note: parsed.note,
        isRecurring: parsed.isRecurring,
        frequency: parsed.frequency,
        weekday: parsed.weekday
      });

      if (!Store.wasLastSaveOk()) {
        renderAll();
        return false;
      }

      $('quickEntryInput').value = '';
      var expMonth = (savedExp && savedExp.date ? savedExp.date : parsed.date).slice(0, 7);
      if (expMonth !== ui.selectedMonth) {
        ui.selectedMonth = expMonth;
        ui.selectedCategoryFilter = null;
      }
      renderAll();
      showQuickSaveToast(savedExp);
      return true;
    } catch (err) {
      errEl.textContent = err.message || 'حصل خطأ أثناء الحفظ';
      errEl.hidden = false;
      return false;
    }
  }

  function initSpeechRecognition() {
    var SpeechRec = root.SpeechRecognition || root.webkitSpeechRecognition;
    var micBtn = $('btnQuickMic');
    if (!SpeechRec || !micBtn) {
      if (micBtn) micBtn.hidden = true;
      return;
    }

    micBtn.hidden = false;
    var rec = new SpeechRec();
    rec.lang = 'ar-EG';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    ui.speechRecognition = rec;

    function stopListeningVisual() {
      ui.isListening = false;
      micBtn.classList.remove('is-listening');
      micBtn.setAttribute('title', 'سجّل مصروفك بالصوت (مصري)');
    }

    rec.onstart = function () {
      ui.isListening = true;
      micBtn.classList.add('is-listening');
      micBtn.setAttribute('title', 'بيسمعك... اضغط للإيقاف');
      $('quickEntryError').hidden = true;
    };

    rec.onresult = function (ev) {
      stopListeningVisual();
      var transcript = '';
      if (ev.results && ev.results[0] && ev.results[0][0]) {
        transcript = ev.results[0][0].transcript || '';
      }
      if (transcript.trim()) {
        $('quickEntryInput').value = transcript.trim();
        submitQuickEntry(transcript.trim());
      }
    };

    rec.onerror = function (ev) {
      stopListeningVisual();
      var errCode = ev && ev.error ? ev.error : '';
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        showToast('اسمح للمتصفح باستخدام المايك عشان التسجيل الصوتي يشتغل.', 'error');
      } else if (errCode === 'no-speech') {
        showToast('مسمعتش كلام واضح، جرّب تاني.', 'warning');
      } else if (errCode !== 'aborted') {
        showToast('حصلت مشكلة في التسجيل الصوتي، جرّب تكتب المصروف.', 'error');
      }
    };

    rec.onend = function () {
      stopListeningVisual();
    };

    micBtn.addEventListener('click', function () {
      if (ui.isListening) {
        try { rec.stop(); } catch (e) {}
      } else {
        try { rec.start(); } catch (e) { stopListeningVisual(); }
      }
    });
  }

  /* ---------- Theme Management ---------- */
  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme') || 'dark';
    var next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(App.THEME_KEY, next);
    } catch (e) {}
    var meta = $('metaThemeColor');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#0B1120' : '#F8FAFC');
    showToast(next === 'dark' ? 'تم تفعيل الوضع الغامق' : 'تم تفعيل الوضع الفاتح', 'success');
  }

  /* ---------- Modal Management ---------- */
  function openModal(id, focusElId) {
    var modal = $(id);
    if (!modal) return;
    if (modal.hidden) {
      ensureBackGuard();
    }
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    ui.activeModalId = id;
    document.body.style.overflow = 'hidden';
    if (focusElId) {
      setTimeout(function () {
        var el = $(focusElId);
        if (el) el.focus();
      }, 60);
    }
  }

  function closeModal(id) {
    var modal = $(id);
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    if (id === 'confirmModal' && typeof ui.confirmCancelHandler === 'function') {
      var cancelFn = ui.confirmCancelHandler;
      ui.confirmCancelHandler = null;
      cancelFn();
    }
    if (ui.activeModalId === id) ui.activeModalId = null;
    // Restore scroll if no other modals are open
    var openModals = document.querySelectorAll('.modal-backdrop:not([hidden])');
    if (openModals.length === 0) {
      document.body.style.overflow = '';
    }
  }

  function closeAllModals() {
    var modals = document.querySelectorAll('.modal-backdrop');
    for (var i = 0; i < modals.length; i++) {
      modals[i].hidden = true;
      modals[i].setAttribute('aria-hidden', 'true');
    }
    if (typeof ui.confirmCancelHandler === 'function') {
      var cancelFn = ui.confirmCancelHandler;
      ui.confirmCancelHandler = null;
      cancelFn();
    }
    ui.activeModalId = null;
    document.body.style.overflow = '';
  }

  /* ---------- Category Picker, Type Switch & Schedule Inside Add/Edit Modal ---------- */
  function initRecurringDropdowns() {
    var wdSelect = $('expRecWeekday');
    if (wdSelect && wdSelect.options.length === 0) {
      for (var w = 0; w < App.WEEKDAY_NAMES.length; w++) {
        var opt = document.createElement('option');
        opt.value = String(w);
        opt.textContent = App.WEEKDAY_NAMES[w];
        wdSelect.appendChild(opt);
      }
    }
    var mSelect = $('expRecYearMonth');
    if (mSelect && mSelect.options.length === 0) {
      for (var m = 0; m < App.MONTH_NAMES.length; m++) {
        var mOpt = document.createElement('option');
        mOpt.value = String(m + 1);
        mOpt.textContent = App.MONTH_NAMES[m];
        mSelect.appendChild(mOpt);
      }
    }
  }

  function buildCategoryPicker(activeCat, entryType) {
    var wrap = $('expCategoryPicker');
    var type = entryType || ui.entryModalType || 'expense';
    var list = (type === 'income') ? App.INCOME_CATEGORIES.slice() : Store.getVisibleExpenseCategories();

    // If editing an entry whose category is hidden, keep it visible in picker
    var hasActive = false;
    for (var chk = 0; chk < list.length; chk++) {
      if (list[chk].id === activeCat) {
        hasActive = true;
        break;
      }
    }
    if (!hasActive && activeCat) {
      if (type === 'expense' && App.isValidCategory(activeCat)) {
        list.push(App.getCategoryMeta(activeCat));
        hasActive = true;
      }
    }
    var selectedCat = hasActive ? activeCat : (list.length > 0 ? list[0].id : 'أخرى');

    var html = '';
    for (var i = 0; i < list.length; i++) {
      var cat = list[i];
      var isSel = cat.id === selectedCat;
      html +=
        '<button type="button" class="cat-pick-btn' + (isSel ? ' active' : '') + '"' +
        ' data-cat="' + App.escapeHtml(cat.id) + '" role="radio" aria-checked="' + (isSel ? 'true' : 'false') + '">' +
          '<span class="cat-icon-badge" style="background:' + safeColor(cat.tint, 'rgba(100,116,139,0.14)') + '; color:' + safeColor(cat.color) + ';">' + cat.icon + '</span>' +
          '<span>' + App.escapeHtml(cat.label) + '</span>' +
        '</button>';
    }
    wrap.innerHTML = html;
    $('expCategory').value = selectedCat;

    var btns = wrap.querySelectorAll('.cat-pick-btn');
    for (var j = 0; j < btns.length; j++) {
      btns[j].addEventListener('click', function () {
        var chosen = this.getAttribute('data-cat');
        $('expCategory').value = chosen;
        var all = wrap.querySelectorAll('.cat-pick-btn');
        for (var k = 0; k < all.length; k++) {
          var active = all[k].getAttribute('data-cat') === chosen;
          all[k].className = 'cat-pick-btn' + (active ? ' active' : '');
          all[k].setAttribute('aria-checked', active ? 'true' : 'false');
        }
      });
    }
  }

  function setEntryModalType(type, preferredCat) {
    var nextType = type === 'income' ? 'income' : 'expense';
    ui.entryModalType = nextType;
    $('expType').value = nextType;

    var isInc = nextType === 'income';
    $('btnEntryTypeExpense').className = 'entry-type-btn' + (!isInc ? ' active' : '');
    $('btnEntryTypeExpense').setAttribute('aria-selected', !isInc ? 'true' : 'false');
    $('btnEntryTypeIncome').className = 'entry-type-btn' + (isInc ? ' active' : '');
    $('btnEntryTypeIncome').setAttribute('aria-selected', isInc ? 'true' : 'false');

    $('expRecurringTitle').textContent = isInc ? 'دخل ثابت متكرر' : 'مصروف شهري ثابت (متكرر)';

    var isEdit = Boolean($('expId').value);
    if (!isEdit) {
      $('expenseModalTitle').textContent = isInc ? 'إضافة دخل جديد' : 'إضافة مصروف جديد';
      $('btnSaveExpense').textContent = isInc ? 'حفظ الدخل' : 'حفظ المصروف';
    } else {
      $('expenseModalTitle').textContent = isInc ? 'تعديل الدخل' : 'تعديل المصروف';
      $('btnSaveExpense').textContent = 'حفظ التعديلات';
    }

    var fallbackCat = isInc ? 'مرتب' : 'أكل';
    buildCategoryPicker(preferredCat || fallbackCat, nextType);
    updateRecurringDateHint();
  }

  function setEntryModalFrequency(freq) {
    var safeFreq = (freq === 'weekly' || freq === 'yearly') ? freq : 'monthly';
    ui.entryModalFrequency = safeFreq;
    $('expFrequency').value = safeFreq;

    $('recFreqMonthly').className = 'seg-btn' + (safeFreq === 'monthly' ? ' active' : '');
    $('recFreqMonthly').setAttribute('aria-selected', safeFreq === 'monthly' ? 'true' : 'false');
    $('recFreqWeekly').className = 'seg-btn' + (safeFreq === 'weekly' ? ' active' : '');
    $('recFreqWeekly').setAttribute('aria-selected', safeFreq === 'weekly' ? 'true' : 'false');
    $('recFreqYearly').className = 'seg-btn' + (safeFreq === 'yearly' ? ' active' : '');
    $('recFreqYearly').setAttribute('aria-selected', safeFreq === 'yearly' ? 'true' : 'false');

    $('recDayOfMonthWrap').hidden = safeFreq !== 'monthly';
    $('recWeekdayWrap').hidden = safeFreq !== 'weekly';
    $('recYearlyWrap').hidden = safeFreq !== 'yearly';
    updateRecurringDateHint();
  }

  function syncRecurringControlsFromDate(dateVal) {
    if (!App.isValidISODate(dateVal)) return;
    var dayNum = Number(dateVal.slice(8, 10));
    var monthNum = Number(dateVal.slice(5, 7));
    var wd = App.getWeekdayFromISO(dateVal);
    $('expRecDayOfMonth').value = String(dayNum);
    $('expRecWeekday').value = String(wd);
    $('expRecYearDay').value = String(dayNum);
    $('expRecYearMonth').value = String(monthNum);
  }

  function updateRecurringDateHint() {
    var isRec = $('expRecurring').checked;
    $('recurringScheduleOptions').hidden = !isRec;

    var hintEl = $('expRecurringHint');
    var dateVal = $('expDate').value;
    if (!isRec) {
      if (App.isValidISODate(dateVal)) {
        var dayNum = Number(dateVal.slice(8, 10));
        hintEl.textContent = 'يتضاف كل يوم ' + dayNum + ' من الشهر';
      } else {
        hintEl.textContent = 'يتضاف تلقائياً في كل شهر جديد (زي الإيجار أو الاشتراكات)';
      }
      return;
    }

    var freq = ui.entryModalFrequency || 'monthly';
    var rulePreview = {
      frequency: freq,
      dayOfMonth: freq === 'yearly' ? Number($('expRecYearDay').value) : Number($('expRecDayOfMonth').value),
      weekday: Number($('expRecWeekday').value),
      monthOfYear: Number($('expRecYearMonth').value)
    };
    hintEl.textContent = App.formatRecurringSchedule(rulePreview);
  }

  function openAddExpenseModal(defaultRecurring) {
    var today = App.getLocalTodayISO();
    $('expId').value = '';
    $('expAmount').value = '';
    $('expDate').value = today;
    $('expNote').value = '';
    $('expRecurring').checked = Boolean(defaultRecurring);
    $('expAmountError').hidden = true;
    $('expDateError').hidden = true;
    syncRecurringControlsFromDate(today);
    setEntryModalFrequency('monthly');
    setEntryModalType('expense', 'أكل');
    openModal('expenseModal', 'expAmount');
  }

  function openEditExpenseModal(expId) {
    var exp = Store.getExpenseById(expId);
    if (!exp) return;
    var linkedRule = exp.recurringRuleId ? Store.getRecurringRuleById(exp.recurringRuleId) : null;
    $('expId').value = exp.id;
    $('expAmount').value = String(exp.amount);
    $('expDate').value = exp.date;
    $('expNote').value = exp.note || '';
    $('expRecurring').checked = Boolean(exp.isRecurring);
    $('expAmountError').hidden = true;
    $('expDateError').hidden = true;
    syncRecurringControlsFromDate(exp.date);
    if (linkedRule) {
      if (linkedRule.dayOfMonth) {
        $('expRecDayOfMonth').value = String(linkedRule.dayOfMonth);
        $('expRecYearDay').value = String(linkedRule.dayOfMonth);
      }
      if (typeof linkedRule.weekday === 'number') {
        $('expRecWeekday').value = String(linkedRule.weekday);
      }
      if (linkedRule.monthOfYear) {
        $('expRecYearMonth').value = String(linkedRule.monthOfYear);
      }
      setEntryModalFrequency(linkedRule.frequency || 'monthly');
    } else {
      setEntryModalFrequency('monthly');
    }
    setEntryModalType(exp.type || 'expense', exp.category);
    openModal('expenseModal', 'expAmount');
  }

  function handleExpenseFormSubmit(ev) {
    ev.preventDefault();
    var entryType = $('expType').value === 'income' ? 'income' : 'expense';
    var amountRaw = parseFloat($('expAmount').value);
    var dateVal = $('expDate').value;
    var categoryVal = $('expCategory').value || 'أخرى';
    var noteVal = $('expNote').value;
    var isRecurring = $('expRecurring').checked;
    var freq = $('expFrequency').value || 'monthly';
    var editId = $('expId').value;

    var hasErr = false;
    if (!isFinite(amountRaw) || amountRaw <= 0) {
      $('expAmountError').textContent = 'اكتب مبلغ صح أكبر من صفر.';
      $('expAmountError').hidden = false;
      hasErr = true;
    } else {
      $('expAmountError').hidden = true;
    }

    if (!App.isValidISODate(dateVal)) {
      $('expDateError').textContent = 'اختار تاريخ صحيح.';
      $('expDateError').hidden = false;
      hasErr = true;
    } else {
      $('expDateError').hidden = true;
    }

    if (hasErr) return;

    var payload = {
      type: entryType,
      amount: amountRaw,
      category: categoryVal,
      date: dateVal,
      note: noteVal,
      isRecurring: isRecurring,
      frequency: isRecurring ? freq : null,
      dayOfMonth: isRecurring
        ? (freq === 'yearly' ? Number($('expRecYearDay').value) : (freq === 'monthly' ? Number($('expRecDayOfMonth').value) : null))
        : null,
      weekday: (isRecurring && freq === 'weekly') ? Number($('expRecWeekday').value) : null,
      monthOfYear: (isRecurring && freq === 'yearly') ? Number($('expRecYearMonth').value) : null
    };

    try {
      var targetMonth = dateVal.slice(0, 7);
      if (editId) {
        Store.updateExpense(editId, payload);
        if (Store.wasLastSaveOk()) {
          showToast(entryType === 'income' ? 'تم تعديل الدخل بنجاح' : 'تم تعديل المصروف بنجاح', 'success');
        }
      } else {
        Store.addExpense(payload);
        if (Store.wasLastSaveOk()) {
          var kindWord = entryType === 'income' ? 'الدخل' : 'المصروف';
          showToast(isRecurring ? ('تم إضافة ' + kindWord + ' وتفعيل التكرار') : ('تم إضافة ' + kindWord + ' بنجاح'), 'success');
        }
      }

      closeModal('expenseModal');
      if (targetMonth !== ui.selectedMonth) {
        ui.selectedMonth = targetMonth;
        ui.selectedCategoryFilter = null;
      }
      renderAll();
    } catch (err) {
      showToast(err.message || 'حصل خطأ أثناء الحفظ', 'error');
    }
  }

  /* ---------- Delete Expense / Income Confirmation ---------- */
  function openDeleteExpenseConfirm(expId) {
    var exp = Store.getExpenseById(expId);
    if (!exp) return;

    clearAllToasts();
    var isIncome = exp.type === 'income';
    var kindNoun = isIncome ? 'الدخل' : 'المصروف';
    var label = exp.note ? ('"' + exp.note + '"') : exp.category;
    $('confirmTitle').textContent = 'مسح ' + kindNoun;
    $('confirmExtraInputWrap').hidden = true;
    var actions = $('confirmActions');
    actions.innerHTML = '';

    if (exp.isRecurring && exp.recurringRuleId) {
      var linkedRule = Store.getRecurringRuleById(exp.recurringRuleId);
      var freq = linkedRule ? (linkedRule.frequency || 'monthly') : 'monthly';
      var singleBtnText = freq === 'monthly' ? 'امسح الشهر ده بس' : 'امسح المرة دي بس';

      $('confirmMessage').textContent =
        kindNoun + ' ' + label + ' (' + App.formatEGP(exp.amount) + ') متكرر تلقائياً. تحب تمسحه المرة دي بس ولا توقّف تكراره كمان؟';

      var btnMonthOnly = document.createElement('button');
      btnMonthOnly.type = 'button';
      btnMonthOnly.className = 'btn btn-soft';
      btnMonthOnly.textContent = singleBtnText;
      btnMonthOnly.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'single');
        closeModal('confirmModal');
        if (saved) showToast('تم مسح ' + kindNoun + ' من التاريخ ده بس', 'success');
        renderAll();
      });

      var btnStopAll = document.createElement('button');
      btnStopAll.type = 'button';
      btnStopAll.className = 'btn btn-danger';
      btnStopAll.textContent = 'امسح ووقّف التكرار';
      btnStopAll.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'stop_recurring');
        closeModal('confirmModal');
        if (saved) showToast('تم المسح وإيقاف التكرار', 'success');
        renderAll();
      });

      var btnCancelRec = document.createElement('button');
      btnCancelRec.type = 'button';
      btnCancelRec.className = 'btn btn-ghost';
      btnCancelRec.textContent = 'إلغاء';
      btnCancelRec.addEventListener('click', function () { closeModal('confirmModal'); });

      actions.appendChild(btnMonthOnly);
      actions.appendChild(btnStopAll);
      actions.appendChild(btnCancelRec);
    } else {
      $('confirmMessage').textContent =
        'متأكد إنك عايز تمسح ' + kindNoun + ' ' + label + ' بقيمة ' + App.formatEGP(exp.amount) + '؟';

      var btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn-danger';
      btnDel.textContent = 'أيوه، امسح ' + kindNoun;
      btnDel.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'single');
        closeModal('confirmModal');
        if (saved) showToast('تم مسح ' + kindNoun, 'success');
        renderAll();
      });

      var btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.className = 'btn btn-ghost';
      btnCancel.textContent = 'إلغاء';
      btnCancel.addEventListener('click', function () { closeModal('confirmModal'); });

      actions.appendChild(btnDel);
      actions.appendChild(btnCancel);
    }

    openModal('confirmModal');
  }

  /* ---------- Opening Balance Modal ---------- */
  function openOpeningBalanceModal() {
    $('openingBalanceInput').value = String(Store.getOpeningBalance());
    $('openingBalanceError').hidden = true;
    openModal('openingBalanceModal', 'openingBalanceInput');
  }

  function handleOpeningBalanceSubmit(ev) {
    ev.preventDefault();
    var rawStr = $('openingBalanceInput').value.trim();
    var val = rawStr === '' ? 0 : parseFloat(rawStr);
    if (!isFinite(val)) {
      $('openingBalanceError').textContent = 'اكتب رقم صحيح للرصيد الابتدائي.';
      $('openingBalanceError').hidden = false;
      return;
    }
    $('openingBalanceError').hidden = true;
    var saved = Store.setOpeningBalance(val);
    closeModal('openingBalanceModal');
    if (saved) showToast('تم حفظ الرصيد الابتدائي', 'success');
    renderAll();
  }

  /* ---------- Budget Modal (Total + Per-Category Caps) ---------- */
  function renderCategoryBudgetInputs(scope) {
    var listEl = $('categoryBudgetInputsList');
    if (!listEl) return;
    var visibleCats = Store.getVisibleExpenseCategories();
    var existingMap = Store.getCategoryBudgetsForScope(scope, ui.selectedMonth);
    var html = '';
    for (var i = 0; i < visibleCats.length; i++) {
      var cat = visibleCats[i];
      var val = existingMap[cat.id] ? String(existingMap[cat.id]) : '';
      html +=
        '<div class="cat-budget-input-row">' +
          '<label class="cat-budget-input-label" for="catBudget_' + i + '">' +
            '<span class="cat-budget-dot" style="background:' + safeColor(cat.color) + ';"></span>' +
            '<span>' + App.escapeHtml(cat.label) + '</span>' +
          '</label>' +
          '<input type="number" id="catBudget_' + i + '" class="cat-budget-input" data-cat-id="' + App.escapeHtml(cat.id) + '" placeholder="بدون حد" step="1" min="1" inputmode="decimal" value="' + App.escapeHtml(val) + '">' +
        '</div>';
    }
    listEl.innerHTML = html;
  }

  function syncBudgetModalForScope(scope) {
    var scopeAmt = Store.getBudgetForScope(scope, ui.selectedMonth);
    $('budgetAmountInput').value = scopeAmt ? String(scopeAmt) : '';
    renderCategoryBudgetInputs(scope);
    $('btnRemoveBudget').hidden = !scopeAmt;
  }

  function openBudgetModal() {
    var budget = Store.getBudgetForMonth(ui.selectedMonth);
    $('budgetError').hidden = true;
    $('budgetScopeMonthLabel').textContent = 'شهر ' + App.formatMonthLabel(ui.selectedMonth) + ' بس';

    var scopeVal = budget.scope === 'month' ? 'month' : 'default';
    var radios = document.querySelectorAll('input[name="budgetScope"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].checked = (radios[i].value === scopeVal);
    }

    syncBudgetModalForScope(scopeVal);
    openModal('budgetModal', 'budgetAmountInput');
  }

  function handleBudgetFormSubmit(ev) {
    ev.preventDefault();
    var checked = document.querySelector('input[name="budgetScope"]:checked');
    var scope = checked ? checked.value : 'default';

    var rawTotal = $('budgetAmountInput').value.trim();
    var hasTotal = rawTotal !== '';
    var amt = hasTotal ? parseFloat(rawTotal) : NaN;
    if (hasTotal && (!isFinite(amt) || amt <= 0)) {
      $('budgetError').textContent = 'اكتب قيمة ميزانية صحيحة أكبر من صفر.';
      $('budgetError').hidden = false;
      return;
    }

    var catInputs = document.querySelectorAll('#categoryBudgetInputsList .cat-budget-input');
    var catMap = {};
    var hasAnyCatCap = false;
    for (var i = 0; i < catInputs.length; i++) {
      var cid = catInputs[i].getAttribute('data-cat-id');
      var valStr = catInputs[i].value.trim();
      if (valStr === '') {
        catMap[cid] = null;
      } else {
        var cNum = parseFloat(valStr);
        if (!isFinite(cNum) || cNum <= 0) {
          $('budgetError').textContent = 'ميزانية فئة "' + cid + '" لازم تكون أكبر من صفر.';
          $('budgetError').hidden = false;
          return;
        }
        catMap[cid] = cNum;
        hasAnyCatCap = true;
      }
    }

    var existingScopeTotal = Store.getBudgetForScope(scope, ui.selectedMonth);
    var existingCatMap = Store.getCategoryBudgetsForScope(scope, ui.selectedMonth);
    var hadExistingCatCaps = Object.keys(existingCatMap).length > 0;

    if (!hasTotal && !hasAnyCatCap && !existingScopeTotal && !hadExistingCatCaps) {
      $('budgetError').textContent = 'اكتب قيمة ميزانية صحيحة أكبر من صفر.';
      $('budgetError').hidden = false;
      return;
    }

    $('budgetError').hidden = true;
    var saved = true;
    if (hasTotal) {
      saved = Store.setBudget(amt, scope, ui.selectedMonth);
    } else if (existingScopeTotal) {
      saved = Store.removeBudget(scope, ui.selectedMonth);
    }
    if (saved) {
      saved = Store.setCategoryBudgets(catMap, scope, ui.selectedMonth);
    }

    closeModal('budgetModal');
    if (saved) {
      showToast(scope === 'month' ? 'تم حفظ ميزانية الشهر ده' : 'تم حفظ الميزانية الشهرية الافتراضية', 'success');
    }
    renderAll();
  }

  function handleRemoveBudget() {
    var checked = document.querySelector('input[name="budgetScope"]:checked');
    var scope = checked ? checked.value : Store.getBudgetForMonth(ui.selectedMonth).scope;
    var saved = Store.removeBudget(scope, ui.selectedMonth);
    closeModal('budgetModal');
    if (saved) showToast('تم إلغاء الميزانية', 'success');
    renderAll();
  }

  /* ---------- Recurring Rules Manager Modal ---------- */
  function renderRecurringModalList() {
    var rules = Store.getActiveRecurringRules(ui.selectedMonth);
    var list = $('recurringRulesList');

    if (rules.length === 0) {
      list.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش مصاريف ثابتة حالياً</p>' +
          '<p class="empty-desc">لما تضيف إيجار أو مرتب أو اشتراك وتفعّل التكرار، هيظهر هنا ويتضاف تلقائياً.</p>' +
        '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var isInc = r.type === 'income';
      var meta = App.getEntryCategoryMeta(r.type, r.category);
      var title = r.note || meta.label;
      var schedText = App.formatRecurringSchedule(r);
      var startLabel = r.startMonth ? App.formatMonthLabel(r.startMonth) : '';
      html +=
        '<div class="recurring-rule-item">' +
          '<div class="expense-main">' +
            '<span class="cat-icon-badge" style="background:' + safeColor(meta.tint, 'rgba(100,116,139,0.14)') + '; color:' + safeColor(meta.color) + ';">' + meta.icon + '</span>' +
            '<div class="expense-info">' +
              '<div class="expense-title-line">' +
                '<strong class="expense-note">' + App.escapeHtml(title) + '</strong>' +
                '<span class="recurring-type-badge' + (isInc ? ' is-income' : '') + '">' + (isInc ? 'دخل' : 'مصروف') + '</span>' +
              '</div>' +
              '<span class="recurring-rule-meta">' + App.escapeHtml(meta.label) + ' • ' + App.escapeHtml(schedText) + (startLabel ? (' • من ' + App.escapeHtml(startLabel)) : '') + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="expense-side">' +
            '<strong class="expense-amount' + (isInc ? ' is-income' : '') + '">' + (isInc ? '<span dir="ltr">+' + App.formatNumber(r.amount) + '</span> ج.م' : App.formatEGP(r.amount)) + '</strong>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm btn-stop-rule" data-rule-id="' + App.escapeHtml(r.id) + '">إيقاف</button>' +
          '</div>' +
        '</div>';
    }
    list.innerHTML = html;

    var stopBtns = list.querySelectorAll('.btn-stop-rule');
    for (var b = 0; b < stopBtns.length; b++) {
      stopBtns[b].addEventListener('click', function () {
        var rId = this.getAttribute('data-rule-id');
        var saved = Store.stopRecurringRule(rId, ui.selectedMonth);
        if (saved) showToast('تم إيقاف التكرار', 'success');
        renderRecurringModalList();
        renderAll();
      });
    }
  }

  /* ---------- Home Screen Card Layout Order (masroufi_layout_v1) ---------- */
  function isDefaultLayoutOrder(order) {
    if (!Array.isArray(order) || order.length !== DEFAULT_LAYOUT_ORDER.length) return true;
    for (var i = 0; i < DEFAULT_LAYOUT_ORDER.length; i++) {
      if (order[i] !== DEFAULT_LAYOUT_ORDER[i]) return false;
    }
    return true;
  }

  function loadLayoutOrder() {
    try {
      var raw = root.localStorage.getItem(App.LAYOUT_KEY);
      if (!raw) return DEFAULT_LAYOUT_ORDER.slice();
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length !== DEFAULT_LAYOUT_ORDER.length) {
        return DEFAULT_LAYOUT_ORDER.slice();
      }
      var seen = {};
      for (var i = 0; i < parsed.length; i++) {
        if (!LAYOUT_CARD_IDS[parsed[i]] || seen[parsed[i]]) return DEFAULT_LAYOUT_ORDER.slice();
        seen[parsed[i]] = true;
      }
      return parsed;
    } catch (e) {
      return DEFAULT_LAYOUT_ORDER.slice();
    }
  }

  function saveLayoutOrder() {
    try {
      root.localStorage.setItem(App.LAYOUT_KEY, JSON.stringify(ui.layoutOrder));
    } catch (e) {}
  }

  function applyCardLayoutOrder() {
    var view = $('overviewView');
    var summaryGrid = $('summaryGridSection');
    var dashboardGrid = $('dashboardGridSection');
    if (!view || !summaryGrid || !dashboardGrid) return;

    var cardHero = $('cardHero');
    var cardBalance = $('cardBalance');
    var cardBudget = $('cardBudget');
    var cardBreakdown = $('cardBreakdown');
    var cardList = $('cardList');
    if (!cardHero || !cardBalance || !cardBudget || !cardBreakdown || !cardList) return;

    if (isDefaultLayoutOrder(ui.layoutOrder)) {
      view.classList.remove('is-custom-layout');
      summaryGrid.appendChild(cardHero);
      summaryGrid.appendChild(cardBalance);
      summaryGrid.appendChild(cardBudget);
      dashboardGrid.appendChild(cardBreakdown);
      dashboardGrid.appendChild(cardList);
      return;
    }

    view.classList.add('is-custom-layout');
    for (var i = 0; i < ui.layoutOrder.length; i++) {
      var cardEl = $(LAYOUT_CARD_IDS[ui.layoutOrder[i]]);
      if (cardEl) view.appendChild(cardEl);
    }
  }

  function renderLayoutOrderList() {
    var wrap = $('layoutOrderList');
    if (!wrap) return;
    var html = '';
    for (var i = 0; i < ui.layoutOrder.length; i++) {
      var key = ui.layoutOrder[i];
      var label = LAYOUT_CARD_LABELS[key] || key;
      html +=
        '<div class="layout-order-row is-draggable" data-card-key="' + App.escapeHtml(key) + '" tabindex="0" role="listitem" aria-label="اسحب لترتيب ' + App.escapeHtml(label) + '">' +
          '<span class="layout-drag-handle" aria-hidden="true">&#x283F;</span>' +
          '<span class="layout-order-num">' + (i + 1) + '</span>' +
          '<span class="layout-order-name">' + App.escapeHtml(label) + '</span>' +
          '<span class="layout-drag-hint" aria-hidden="true">اسحب</span>' +
        '</div>';
    }
    wrap.innerHTML = html;

    function syncOrderFromDom() {
      var rows = wrap.querySelectorAll('.layout-order-row');
      var next = [];
      for (var r = 0; r < rows.length; r++) {
        var k = rows[r].getAttribute('data-card-key');
        if (k && LAYOUT_CARD_IDS[k]) next.push(k);
        var numEl = rows[r].querySelector('.layout-order-num');
        if (numEl) numEl.textContent = String(r + 1);
      }
      if (next.length === DEFAULT_LAYOUT_ORDER.length) {
        ui.layoutOrder = next;
        saveLayoutOrder();
        applyCardLayoutOrder();
      }
    }

    var dragState = null;

    function finishDrag() {
      if (!dragState) return;
      var draggingRow = dragState.row;
      draggingRow.classList.remove('is-dragging');
      wrap.classList.remove('is-sorting');
      dragState = null;
      syncOrderFromDom();
    }

    function moveDraggedByClientY(clientY) {
      if (!dragState) return;
      var draggingRow = dragState.row;
      var siblings = wrap.querySelectorAll('.layout-order-row');
      for (var s = 0; s < siblings.length; s++) {
        var sib = siblings[s];
        if (sib === draggingRow) continue;
        var rect = sib.getBoundingClientRect();
        var midY = rect.top + (rect.height / 2);
        if (clientY < midY) {
          if (sib !== draggingRow.nextSibling) {
            wrap.insertBefore(draggingRow, sib);
            syncOrderFromDom();
          }
          return;
        }
      }
      if (wrap.lastElementChild !== draggingRow) {
        wrap.appendChild(draggingRow);
        syncOrderFromDom();
      }
    }

    var rows = wrap.querySelectorAll('.layout-order-row');
    for (var idx = 0; idx < rows.length; idx++) {
      (function (rowEl) {
        rowEl.addEventListener('pointerdown', function (ev) {
          if (ev.button && ev.button !== 0) return;
          ev.preventDefault();
          dragState = { row: rowEl, pointerId: ev.pointerId };
          rowEl.classList.add('is-dragging');
          wrap.classList.add('is-sorting');
          if (typeof rowEl.setPointerCapture === 'function') {
            try { rowEl.setPointerCapture(ev.pointerId); } catch (e) {}
          }
        });

        rowEl.addEventListener('pointermove', function (ev) {
          if (!dragState || dragState.row !== rowEl || dragState.pointerId !== ev.pointerId) return;
          ev.preventDefault();
          moveDraggedByClientY(ev.clientY);
        });

        rowEl.addEventListener('pointerup', function (ev) {
          if (!dragState || dragState.row !== rowEl || dragState.pointerId !== ev.pointerId) return;
          finishDrag();
        });

        rowEl.addEventListener('pointercancel', function () {
          if (!dragState || dragState.row !== rowEl) return;
          finishDrag();
        });

        // Keyboard accessibility: ArrowUp / ArrowDown to reorder focused card
        rowEl.addEventListener('keydown', function (ev) {
          if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
          ev.preventDefault();
          if (ev.key === 'ArrowUp' && rowEl.previousElementSibling) {
            wrap.insertBefore(rowEl, rowEl.previousElementSibling);
            syncOrderFromDom();
            rowEl.focus();
          } else if (ev.key === 'ArrowDown' && rowEl.nextElementSibling) {
            wrap.insertBefore(rowEl.nextElementSibling, rowEl);
            syncOrderFromDom();
            rowEl.focus();
          }
        });
      })(rows[idx]);
    }
  }

  /* ---------- Categories Manager Inside Data Modal ---------- */
  function renderCustomCatPalette() {
    var row = $('customCatColorRow');
    if (!row) return;
    var html = '';
    for (var i = 0; i < App.CUSTOM_CATEGORY_PALETTE.length; i++) {
      var pal = App.CUSTOM_CATEGORY_PALETTE[i];
      var isSel = i === ui.customCatPaletteIdx;
      html +=
        '<button type="button" class="color-swatch-btn' + (isSel ? ' active' : '') + '"' +
        ' data-pal-idx="' + i + '" style="background:' + pal.color + ';"' +
        ' role="radio" aria-checked="' + (isSel ? 'true' : 'false') + '" aria-label="لون ' + App.escapeHtml(pal.name) + '"></button>';
    }
    row.innerHTML = html;

    var btns = row.querySelectorAll('.color-swatch-btn');
    for (var j = 0; j < btns.length; j++) {
      btns[j].addEventListener('click', function () {
        ui.customCatPaletteIdx = Number(this.getAttribute('data-pal-idx')) || 0;
        renderCustomCatPalette();
      });
    }
  }

  function resetCustomCatForm() {
    $('customCatEditId').value = '';
    $('customCatNameInput').value = '';
    $('customCatError').hidden = true;
    $('btnSaveCustomCat').textContent = 'إضافة';
    $('btnCancelCustomCatEdit').hidden = true;
    ui.customCatPaletteIdx = 0;
    renderCustomCatPalette();
  }

  function openDeleteCustomCategoryConfirm(catId) {
    clearAllToasts();
    $('confirmTitle').textContent = 'مسح الفئة المخصصة';
    $('confirmExtraInputWrap').hidden = true;
    $('confirmMessage').textContent =
      'متأكد إنك عايز تمسح فئة "' + catId + '"؟ أي مصاريف أو قواعد ثابتة متسجلة فيها هتتحول تلقائياً لفئة "أخرى" وميزانيتها هتتمسح.';

    var actions = $('confirmActions');
    actions.innerHTML = '';

    var btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'btn btn-danger';
    btnDel.textContent = 'أيوه، امسح الفئة';
    btnDel.addEventListener('click', function () {
      var saved = Store.deleteCustomCategory(catId);
      if (ui.selectedCategoryFilter && ui.selectedCategoryFilter.type === 'expense' && ui.selectedCategoryFilter.category === catId) {
        ui.selectedCategoryFilter = null;
      }
      closeModal('confirmModal');
      if (saved) showToast('تم مسح الفئة ونقل مصاريفها إلى أخرى', 'success');
      renderCategoriesManager();
      renderAll();
    });

    var btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'btn btn-ghost';
    btnCancel.textContent = 'إلغاء';
    btnCancel.addEventListener('click', function () { closeModal('confirmModal'); });

    actions.appendChild(btnDel);
    actions.appendChild(btnCancel);
    openModal('confirmModal');
  }

  function renderCategoriesManager() {
    var customListEl = $('customCategoriesList');
    var builtInListEl = $('builtInCategoriesList');
    if (!customListEl || !builtInListEl) return;

    var customCats = Store.getCustomCategories();
    if (customCats.length === 0) {
      customListEl.innerHTML = '<p class="field-hint" style="margin:2px 0;">لسه ماضفتش فئات مخصصة.</p>';
    } else {
      var cHtml = '';
      for (var i = 0; i < customCats.length; i++) {
        var c = customCats[i];
        cHtml +=
          '<div class="cat-manager-row">' +
            '<div class="cat-manager-left">' +
              '<span class="cat-icon-badge" style="background:' + safeColor(c.tint, 'rgba(100,116,139,0.14)') + '; color:' + safeColor(c.color) + ';" aria-hidden="true">' + App.CUSTOM_CATEGORY_ICON + '</span>' +
              '<span>' + App.escapeHtml(c.label) + '</span>' +
            '</div>' +
            '<div class="cat-manager-actions">' +
              '<button type="button" class="btn btn-soft btn-sm btn-edit-custom-cat" data-cat-id="' + App.escapeHtml(c.id) + '" aria-label="تعديل فئة ' + App.escapeHtml(c.label) + '">تعديل</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-sm btn-del-custom-cat" data-cat-id="' + App.escapeHtml(c.id) + '" aria-label="مسح فئة ' + App.escapeHtml(c.label) + '">مسح</button>' +
            '</div>' +
          '</div>';
      }
      customListEl.innerHTML = cHtml;

      var editBtns = customListEl.querySelectorAll('.btn-edit-custom-cat');
      for (var eb = 0; eb < editBtns.length; eb++) {
        editBtns[eb].addEventListener('click', function () {
          var cid = this.getAttribute('data-cat-id');
          var target = null;
          for (var k = 0; k < customCats.length; k++) {
            if (customCats[k].id === cid) { target = customCats[k]; break; }
          }
          if (!target) return;
          $('customCatEditId').value = target.id;
          $('customCatNameInput').value = target.label;
          $('customCatError').hidden = true;
          $('btnSaveCustomCat').textContent = 'حفظ';
          $('btnCancelCustomCatEdit').hidden = false;
          ui.customCatPaletteIdx = 0;
          for (var p = 0; p < App.CUSTOM_CATEGORY_PALETTE.length; p++) {
            if (App.CUSTOM_CATEGORY_PALETTE[p].color.toLowerCase() === String(target.color || '').toLowerCase()) {
              ui.customCatPaletteIdx = p;
              break;
            }
          }
          renderCustomCatPalette();
          $('customCatNameInput').focus();
        });
      }

      var delBtns = customListEl.querySelectorAll('.btn-del-custom-cat');
      for (var db = 0; db < delBtns.length; db++) {
        delBtns[db].addEventListener('click', function () {
          openDeleteCustomCategoryConfirm(this.getAttribute('data-cat-id'));
        });
      }
    }

    var hiddenList = Store.getHiddenCategories();
    var hiddenMap = {};
    for (var h = 0; h < hiddenList.length; h++) hiddenMap[hiddenList[h]] = true;

    var bHtml = '';
    for (var b = 0; b < App.CATEGORIES.length; b++) {
      var bc = App.CATEGORIES[b];
      var isHidden = Boolean(hiddenMap[bc.id]);
      bHtml +=
        '<div class="cat-manager-row' + (isHidden ? ' is-hidden-cat' : '') + '">' +
          '<div class="cat-manager-left">' +
            '<span class="cat-icon-badge" style="background:' + bc.tint + '; color:' + bc.color + ';" aria-hidden="true">' + bc.icon + '</span>' +
            '<span>' + App.escapeHtml(bc.label) + (isHidden ? ' (مخفية)' : '') + '</span>' +
          '</div>' +
          '<div class="cat-manager-actions">' +
            '<button type="button" class="btn btn-soft btn-sm btn-toggle-hide-cat" data-cat-id="' + App.escapeHtml(bc.id) + '" aria-label="' + (isHidden ? 'إظهار' : 'إخفاء') + ' فئة ' + App.escapeHtml(bc.label) + '">' + (isHidden ? 'إظهار' : 'إخفاء') + '</button>' +
          '</div>' +
        '</div>';
    }
    builtInListEl.innerHTML = bHtml;

    var toggleBtns = builtInListEl.querySelectorAll('.btn-toggle-hide-cat');
    for (var tb = 0; tb < toggleBtns.length; tb++) {
      toggleBtns[tb].addEventListener('click', function () {
        var cid = this.getAttribute('data-cat-id');
        Store.toggleHideCategory(cid);
        renderCategoriesManager();
        renderAll();
      });
    }
  }

  function handleCustomCatSubmit(ev) {
    ev.preventDefault();
    var editId = $('customCatEditId').value;
    var nameVal = $('customCatNameInput').value.trim();
    var pal = App.CUSTOM_CATEGORY_PALETTE[ui.customCatPaletteIdx] || App.CUSTOM_CATEGORY_PALETTE[0];
    var errEl = $('customCatError');

    try {
      if (editId) {
        Store.updateCustomCategory(editId, nameVal, pal.color, pal.tint);
        if (Store.wasLastSaveOk()) showToast('تم تعديل الفئة بنجاح', 'success');
      } else {
        Store.addCustomCategory(nameVal, pal.color, pal.tint);
        if (Store.wasLastSaveOk()) showToast('تم إضافة الفئة "' + nameVal + '"', 'success');
      }
      resetCustomCatForm();
      renderCategoriesManager();
      renderAll();
    } catch (err) {
      errEl.textContent = err.message || 'تعذر حفظ الفئة.';
      errEl.hidden = false;
    }
  }

  /* ---------- Automatic Backup UI & Restore Flow ---------- */
  function formatSnapshotReason(reason, id) {
    if (id && id.indexOf('pre-restore-') === 0) return 'لقطة أمان قبل الاستعادة';
    if (id && id.indexOf('pre-clear-') === 0) return 'لقطة أمان قبل المسح';
    if (reason === 'auto') return 'نسخة تلقائية (بعد تعديلات)';
    if (reason === 'visibility') return 'نسخة تلقائية (عند الخروج)';
    return 'نسخة يومية تلقائية';
  }

  function formatSnapshotDate(iso) {
    if (!iso) return '—';
    var datePart = App.isoTimestampToLocalDateISO(iso) || iso.slice(0, 10);
    var timePart = '';
    try {
      var dt = new Date(iso);
      if (isFinite(dt.getTime())) {
        timePart = ' ' + App.pad2(dt.getHours()) + ':' + App.pad2(dt.getMinutes());
      }
    } catch (e) {}
    return App.formatArabicDate(datePart) + timePart;
  }

  function confirmRestoreViaModal(record, doneCb) {
    clearAllToasts();
    var snapDateText = formatSnapshotDate(record.createdAt);
    var count = typeof record.entryCount === 'number'
      ? record.entryCount
      : ((record.payload && record.payload.data && Array.isArray(record.payload.data.expenses)) ? record.payload.data.expenses.length : 0);

    $('confirmTitle').textContent = 'استعادة نسخة تلقائية';
    $('confirmExtraInputWrap').hidden = true;
    $('confirmMessage').textContent =
      'متأكد إنك عايز تستعيد النسخة بتاريخ ' + snapDateText + ' (' + App.formatEntryCount(count) + ')؟ هناخد نسخة أمان لحالتك الحالية الأول قبل الاستعادة.';

    var actions = $('confirmActions');
    actions.innerHTML = '';

    var settled = false;
    function settle(confirmed) {
      if (settled) return;
      settled = true;
      ui.confirmCancelHandler = null;
      doneCb(confirmed);
    }
    ui.confirmCancelHandler = function () { settle(false); };

    var btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.className = 'btn btn-primary';
    btnOk.textContent = 'أيوه، استعيد النسخة';
    btnOk.addEventListener('click', function () {
      ui.confirmCancelHandler = null;
      closeModal('confirmModal');
      settle(true);
    });

    var btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'btn btn-ghost';
    btnCancel.textContent = 'إلغاء';
    btnCancel.addEventListener('click', function () {
      closeModal('confirmModal');
      settle(false);
    });

    actions.appendChild(btnOk);
    actions.appendChild(btnCancel);
    openModal('confirmModal');
  }

  function renderAutoBackupSection() {
    var summaryEl = $('autoBackupSummary');
    var toggleBtn = $('btnToggleSnapshots');
    var listWrap = $('snapshotsListWrap');
    var listEl = $('snapshotsList');
    if (!summaryEl || !Backup) return;

    Backup.listSnapshots().then(function (snaps) {
      if (!Backup.isAvailable()) {
        summaryEl.textContent = 'المتصفح ده مش بيسمح بالنسخ التلقائية، استخدم تصدير JSON.';
        if (toggleBtn) toggleBtn.hidden = true;
        if (listWrap) listWrap.hidden = true;
        return;
      }

      if (toggleBtn) toggleBtn.hidden = false;
      if (snaps.length === 0) {
        summaryEl.textContent = 'لسه مفيش نسخ تلقائية محفوظة.';
        if (listEl) listEl.innerHTML = '<p class="field-hint" style="margin:2px 0;">مفيش نسخ محفوظة حالياً.</p>';
        return;
      }

      var newest = snaps[0];
      var newestKB = Math.max(0.1, Math.round((newest.byteSize / 1024) * 10) / 10);
      summaryEl.textContent =
        'عدد النسخ: ' + snaps.length + ' • آخر نسخة: ' + formatSnapshotDate(newest.createdAt) + ' (' + newestKB + ' KB)';

      if (!listEl) return;
      var html = '';
      for (var i = 0; i < snaps.length; i++) {
        var s = snaps[i];
        var kb = Math.max(0.1, Math.round((s.byteSize / 1024) * 10) / 10);
        html +=
          '<div class="snapshot-row">' +
            '<div class="snapshot-info">' +
              '<strong class="snapshot-title">' + App.escapeHtml(formatSnapshotDate(s.createdAt)) + '</strong>' +
              '<span class="snapshot-meta">' + App.escapeHtml(formatSnapshotReason(s.reason, s.id)) + ' • ' + App.escapeHtml(App.formatEntryCount(s.entryCount)) + ' • <span dir="ltr">' + kb + ' KB</span></span>' +
            '</div>' +
            '<button type="button" class="btn btn-soft btn-sm btn-restore-snap" data-snap-id="' + App.escapeHtml(s.id) + '" aria-label="استعادة النسخة">استعادة</button>' +
          '</div>';
      }
      listEl.innerHTML = html;

      var rBtns = listEl.querySelectorAll('.btn-restore-snap');
      for (var r = 0; r < rBtns.length; r++) {
        rBtns[r].addEventListener('click', function () {
          var sid = this.getAttribute('data-snap-id');
          Backup.restoreSnapshot(sid, false).then(function (res) {
            if (res && res.cancelled) return;
            if (res && res.ok) {
              closeModal('dataModal');
              showToast('تم استعادة النسخة الاحتياطية بنجاح (' + App.formatEntryCount(res.stats.expensesCount) + ')', 'success');
              renderAll();
            } else if (res && res.error) {
              showToast(res.error, 'error');
            }
          });
        });
      }
    });
  }

  function renderBackupNudgeUI() {
    var show = Backup ? Backup.shouldShowExportNudge() : false;
    var dot = $('backupNudgeDot');
    var banner = $('backupNudgeBanner');
    if (dot) dot.hidden = !show;
    if (banner) banner.hidden = !show;
  }

  /* ---------- Data Management Modal ---------- */
  function openDataModal() {
    ui.pendingImportData = null;
    ui.snapshotsExpanded = false;
    $('importPreviewCard').hidden = true;
    $('importFileInput').value = '';
    if ($('snapshotsListWrap')) $('snapshotsListWrap').hidden = true;
    if ($('btnShareJson') && !ui.lastExportedFile) $('btnShareJson').hidden = true;
    renderBackupNudgeUI();
    renderStorageSummary();
    renderAutoBackupSection();
    resetCustomCatForm();
    renderCategoriesManager();
    renderLayoutOrderList();
    openModal('dataModal');
  }

  function renderStorageSummary() {
    var stats = Store.getStorageStats();
    $('storageSummaryBox').innerHTML =
      '<div class="storage-stat"><strong>' + stats.totalExpenses + '</strong><span>إجمالي العمليات</span></div>' +
      '<div class="storage-stat"><strong>' + stats.activeRecurring + '</strong><span>عمليات ثابتة</span></div>' +
      '<div class="storage-stat"><strong dir="ltr">' + stats.sizeKB + ' KB</strong><span>مساحة التخزين</span></div>';
  }

  function handleExportJson() {
    var payload = Store.exportPayload();
    var jsonText = JSON.stringify(payload, null, 2);
    var fileName = 'masroufi-backup-' + App.getLocalTodayISO() + '.json';
    var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);

    Store.setLastExportAt(new Date().toISOString());
    renderBackupNudgeUI();

    // Feature-detect native share sheet for exported JSON file
    var shareBtn = $('btnShareJson');
    ui.lastExportedFile = null;
    if (shareBtn) {
      var canShare = false;
      try {
        if (typeof File === 'function') {
          var f = new File([blob], fileName, { type: 'application/json' });
          if (Backup && Backup.canShareBackupFile(f)) {
            ui.lastExportedFile = f;
            canShare = true;
          }
        }
      } catch (e) {}
      shareBtn.hidden = !canShare;
    }

    showToast('تم تنزيل النسخة الاحتياطية (JSON)', 'success');
  }

  function handleShareJson() {
    if (!ui.lastExportedFile || !navigator.share) return;
    navigator.share({
      title: 'نسخة احتياطية — مصروفي',
      files: [ui.lastExportedFile]
    }).catch(function () {});
  }

  function handleImportFileSelected(ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;

    var reader = new FileReader();
    reader.onload = function () {
      var res = Store.validateImportJson(String(reader.result || ''));
      if (!res.ok) {
        ui.pendingImportData = null;
        $('importPreviewCard').hidden = true;
        showToast(res.error, 'error');
        return;
      }
      ui.pendingImportData = res.data;
      $('importPreviewText').textContent =
        'الملف سليم وجاهز للاستيراد: ' + App.formatEntryCount(res.stats.expensesCount) +
        (res.stats.recurringCount > 0 ? (' + ' + res.stats.recurringCount + ' عمليات ثابتة') : '') +
        (res.stats.hasBudget ? ' + إعدادات الميزانية' : '') + '. تختار استبدال ولا دمج؟';
      $('importPreviewCard').hidden = false;
    };
    reader.onerror = function () {
      showToast('تعذر قراءة الملف المختار', 'error');
    };
    reader.readAsText(file, 'utf-8');
  }

  function executeImport(mode) {
    if (!ui.pendingImportData) return;
    var saved = Store.applyImport(ui.pendingImportData, mode);
    ui.pendingImportData = null;
    $('importPreviewCard').hidden = true;
    $('importFileInput').value = '';
    renderStorageSummary();
    renderCategoriesManager();
    renderAll();
    if (saved) {
      showToast(mode === 'replace' ? 'تم استعادة البيانات بنجاح' : 'تم دمج البيانات بنجاح', 'success');
      closeModal('dataModal');
    }
  }

  function openClearAllConfirm() {
    clearAllToasts();
    var stats = Store.getStorageStats();
    $('confirmTitle').textContent = 'تحذير: مسح كل البيانات';
    $('confirmMessage').textContent =
      'أنت على وشك مسح ' + App.formatEntryCount(stats.totalExpenses) +
      ' وكل العمليات الثابتة والميزانيات نهائياً من الجهاز. العملية دي ماينفعش ترجع فيها — يفضّل تاخد نسخة JSON الأول.';

    $('confirmExtraInputWrap').hidden = false;
    var input = $('confirmKeywordInput');
    input.value = '';

    var actions = $('confirmActions');
    actions.innerHTML = '';

    var btnConfirmClear = document.createElement('button');
    btnConfirmClear.type = 'button';
    btnConfirmClear.className = 'btn btn-danger';
    btnConfirmClear.textContent = 'أيوه، امسح كل البيانات نهائياً';
    btnConfirmClear.disabled = true;

    input.oninput = function () {
      btnConfirmClear.disabled = (input.value.trim() !== 'مسح');
    };

    btnConfirmClear.addEventListener('click', function () {
      if (input.value.trim() !== 'مسح') return;
      var finishClear = function () {
        var saved = Store.clearAll();
        ui.typeFilter = 'all';
        ui.selectedCategoryFilter = null;
        ui.searchQuery = '';
        $('searchInput').value = '';
        closeAllModals();
        renderAll();
        if (saved) showToast('تم مسح كل البيانات بنجاح', 'warning');
      };
      if (Backup) {
        Backup.createSnapshot('clear').then(finishClear).catch(finishClear);
      } else {
        finishClear();
      }
    });

    var btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'btn btn-ghost';
    btnCancel.textContent = 'تراجع';
    btnCancel.addEventListener('click', function () { closeModal('confirmModal'); });

    actions.appendChild(btnConfirmClear);
    actions.appendChild(btnCancel);

    openModal('confirmModal', 'confirmKeywordInput');
  }

  /* ---------- Filtering, Sorting & Rendering ---------- */
  function toggleCategoryFilter(catId, type) {
    var entryType = type === 'income' ? 'income' : 'expense';
    if (ui.selectedCategoryFilter && ui.selectedCategoryFilter.type === entryType && ui.selectedCategoryFilter.category === catId) {
      ui.selectedCategoryFilter = null;
    } else {
      ui.selectedCategoryFilter = { type: entryType, category: catId };
      if (entryType === 'expense' && ui.typeFilter === 'income') {
        ui.typeFilter = 'all';
      } else if (entryType === 'income' && ui.typeFilter === 'expense') {
        ui.typeFilter = 'all';
      }
    }
    renderAll();
  }

  function getVisibleEntries(monthItems) {
    var rawQ = ui.searchQuery.trim();
    var q = rawQ ? (Parser && Parser.normalizeArabic ? Parser.normalizeArabic(rawQ) : rawQ.toLowerCase()) : '';
    var filtered = [];
    for (var i = 0; i < monthItems.length; i++) {
      var item = monthItems[i];
      var itemType = item.type === 'income' ? 'income' : 'expense';
      if (ui.typeFilter !== 'all' && itemType !== ui.typeFilter) continue;
      if (ui.selectedCategoryFilter) {
        if (itemType !== ui.selectedCategoryFilter.type || item.category !== ui.selectedCategoryFilter.category) {
          continue;
        }
      }
      if (q) {
        var rawHay = (item.note || '') + ' ' + item.category + ' ' + item.amount;
        var hay = (Parser && Parser.normalizeArabic) ? Parser.normalizeArabic(rawHay) : rawHay.toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      filtered.push(item);
    }

    filtered.sort(function (a, b) {
      if (ui.sortBy === 'date_asc') {
        return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
      }
      if (ui.sortBy === 'amount_desc') {
        return (b.amount - a.amount) || b.date.localeCompare(a.date);
      }
      if (ui.sortBy === 'amount_asc') {
        return (a.amount - b.amount) || b.date.localeCompare(a.date);
      }
      // Default: date_desc
      return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
    });

    return filtered;
  }

  function renderHeaderBadges() {
    var activeRules = Store.getActiveRecurringRules(ui.selectedMonth);
    var badge = $('recurringCountBadge');
    if (activeRules.length > 0) {
      badge.textContent = String(activeRules.length);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
    renderBackupNudgeUI();
  }

  function renderMonthHeader() {
    $('currentMonthLabel').textContent = App.formatMonthLabel(ui.selectedMonth);
    $('btnJumpToday').hidden = (ui.selectedMonth === App.getCurrentMonthKey());
  }

  function renderHeroAndBudget(analytics, balance) {
    $('monthTotalAmount').textContent = App.formatNumber(analytics.total);
    $('monthExpenseCount').textContent = App.formatExpenseCount(analytics.count);
    $('monthDailyAvg').textContent = App.formatEGP(analytics.dailyAverage);
    $('monthDailyAvgHint').textContent = analytics.avgHint;

    // Hero net line (only shown when income > 0 in selected month)
    var heroNetEl = $('heroNetLine');
    if (heroNetEl) {
      if (balance.incomeMonth > 0) {
        heroNetEl.hidden = false;
        if (balance.netMonth >= 0) {
          heroNetEl.className = 'hero-net-line';
          heroNetEl.innerHTML = 'فاضل من الشهر: <span dir="ltr">' + App.formatNumber(balance.netMonth) + '</span> ج.م';
        } else {
          heroNetEl.className = 'hero-net-line is-deficit';
          heroNetEl.innerHTML = 'زيادة على الدخل: <span dir="ltr">' + App.formatNumber(Math.abs(balance.netMonth)) + '</span> ج.م';
        }
      } else {
        heroNetEl.hidden = true;
      }
    }

    // Balance card
    var runEl = $('balanceRunningValue');
    if (runEl) {
      runEl.className = 'balance-headline' + (balance.runningBalance < 0 ? ' is-negative' : '');
      runEl.innerHTML = '<span dir="ltr">' + App.formatNumber(balance.runningBalance) + '</span> ج.م';
    }
    if ($('balanceIncomeValue')) $('balanceIncomeValue').textContent = App.formatEGP(balance.incomeMonth);
    if ($('balanceExpenseValue')) $('balanceExpenseValue').textContent = App.formatEGP(balance.expenseMonth);
    var netValEl = $('balanceNetValue');
    if (netValEl) {
      var netSign = balance.netMonth > 0 ? '+' : (balance.netMonth < 0 ? '-' : '');
      netValEl.className = 'balance-sub-val' + (balance.netMonth > 0 ? ' is-positive' : (balance.netMonth < 0 ? ' is-negative' : ''));
      netValEl.innerHTML = '<span dir="ltr">' + netSign + App.formatNumber(Math.abs(balance.netMonth)) + '</span> ج.م';
    }
    if ($('balanceEmptyHint')) {
      $('balanceEmptyHint').hidden = !(balance.openingBalance === 0 && !balance.hasAnyIncome);
    }

    var b = analytics.budget;
    var btnBudget = $('btnOpenBudget');
    if (!b.amount) {
      $('budgetScopeHint').textContent = 'تابع صرفك أول بأول';
      btnBudget.textContent = 'حدد الميزانية';
      $('budgetEmptyState').hidden = false;
      $('budgetActiveState').hidden = true;
      return;
    }

    $('budgetScopeHint').textContent = b.scope === 'month'
      ? ('ميزانية مخصصة لشهر ' + App.formatMonthLabel(ui.selectedMonth))
      : 'الميزانية الشهرية الافتراضية';
    btnBudget.textContent = 'تعديل الميزانية';
    $('budgetEmptyState').hidden = true;
    $('budgetActiveState').hidden = false;

    $('budgetSpentVal').textContent = App.formatEGP(analytics.total);
    $('budgetLimitVal').textContent = App.formatEGP(b.amount);

    var pctPill = $('budgetPctPill');
    pctPill.textContent = b.percentage + '%';
    pctPill.className = 'budget-pct-pill' + (b.status === 'danger' ? ' is-danger' : (b.status === 'warning' ? ' is-warning' : ''));

    var fill = $('budgetProgressFill');
    fill.style.width = Math.min(100, Math.max(0, b.percentage)).toFixed(1) + '%';
    fill.className = 'progress-fill' + (b.status === 'danger' ? ' is-danger' : (b.status === 'warning' ? ' is-warning' : ''));

    var track = $('budgetProgressTrack');
    track.setAttribute('aria-valuenow', String(Math.round(b.percentage)));

    var statusEl = $('budgetStatusText');
    if (b.status === 'danger') {
      statusEl.className = 'budget-status-text is-danger';
      statusEl.textContent = 'عدّيت الميزانية بـ ' + App.formatEGP(Math.abs(b.remaining)) + '!';
    } else if (b.status === 'warning') {
      statusEl.className = 'budget-status-text is-warning';
      statusEl.textContent = 'خلي بالك! عدّيت 80% من الميزانية • فاضلك ' + App.formatEGP(b.remaining);
    } else {
      statusEl.className = 'budget-status-text is-safe';
      statusEl.textContent = 'في الأمان • فاضلك ' + App.formatEGP(b.remaining) + ' من الميزانية';
    }
  }

  function renderCategoryBreakdown(analytics) {
    var selectedExpCat = (ui.selectedCategoryFilter && ui.selectedCategoryFilter.type === 'expense')
      ? ui.selectedCategoryFilter.category
      : 'all';

    Charts.render(
      $('chartContainer'),
      ui.chartMode,
      analytics.breakdown,
      analytics.total,
      selectedExpCat,
      function (catId) { toggleCategoryFilter(catId, 'expense'); }
    );

    var list = $('categoryBreakdownList');
    var alertsBox = $('categoryBudgetAlerts');
    if (analytics.breakdown.length === 0) {
      list.innerHTML = '';
      if (alertsBox) {
        alertsBox.innerHTML = '';
        alertsBox.hidden = true;
      }
      return;
    }

    var html = '';
    for (var i = 0; i < analytics.breakdown.length; i++) {
      var item = analytics.breakdown[i];
      var isSel = selectedExpCat === item.category;
      var capCls = item.budgetStatus === 'danger' ? ' is-danger' : (item.budgetStatus === 'warning' ? ' is-warning' : '');
      var capTextHtml = item.budgetCap
        ? '<span class="breakdown-cap-text' + capCls + '">من ' + App.formatEGP(item.budgetCap) + '</span>'
        : '';
      var secondBarHtml = item.budgetCap
        ? '<div class="cat-budget-bar-track" title="الميزانية: ' + item.budgetPct + '%">' +
            '<div class="cat-budget-bar-fill' + capCls + '" style="width:' + Math.min(100, item.budgetPct) + '%;"></div>' +
          '</div>'
        : '';

      var itemTint = safeColor(item.meta.tint, 'rgba(100,116,139,0.14)');
      var itemColor = safeColor(item.meta.color);
      html +=
        '<button type="button" class="breakdown-item' + (isSel ? ' is-selected' : '') + '" data-cat="' + App.escapeHtml(item.category) + '">' +
          '<div class="breakdown-row-top">' +
            '<div class="breakdown-cat-info">' +
              '<span class="cat-icon-badge" style="background:' + itemTint + '; color:' + itemColor + ';">' + item.meta.icon + '</span>' +
              '<div>' +
                '<span class="breakdown-cat-name">' + App.escapeHtml(item.meta.label) + '</span>' +
                '<span class="breakdown-cat-count">(' + item.count + ')</span>' +
              '</div>' +
            '</div>' +
            '<div class="breakdown-amounts">' +
              '<span class="breakdown-money">' + App.formatEGP(item.amount) + '</span>' +
              capTextHtml +
              '<span class="breakdown-pct">' + item.percentage + '%</span>' +
            '</div>' +
          '</div>' +
          '<div class="breakdown-bar-track">' +
            '<div class="breakdown-bar-fill" style="width:' + Math.min(100, item.percentage) + '%; background:' + itemColor + ';"></div>' +
          '</div>' +
          secondBarHtml +
        '</button>';
    }
    list.innerHTML = html;

    var btns = list.querySelectorAll('.breakdown-item');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function () {
        toggleCategoryFilter(this.getAttribute('data-cat'), 'expense');
      });
    }

    // Per-category budget alerts (> 80%)
    if (alertsBox) {
      var alerts = analytics.categoryBudgetAlerts || [];
      if (alerts.length === 0) {
        alertsBox.innerHTML = '';
        alertsBox.hidden = true;
      } else {
        var aHtml = '';
        for (var a = 0; a < alerts.length; a++) {
          var al = alerts[a];
          var isOver = al.budgetStatus === 'danger';
          var text = isOver
            ? ('عدّيت ميزانية ' + al.meta.label + ' بـ ' + App.formatEGP(Math.abs(al.budgetRemaining)) + ' (' + al.budgetPct + '%)')
            : ('خلي بالك: فئة ' + al.meta.label + ' وصلت ' + al.budgetPct + '% من الميزانية (فاضلك ' + App.formatEGP(al.budgetRemaining) + ')');
          aHtml += '<div class="cat-budget-alert-item ' + (isOver ? 'is-danger' : 'is-warning') + '">' + App.escapeHtml(text) + '</div>';
        }
        alertsBox.innerHTML = aHtml;
        alertsBox.hidden = false;
      }
    }
  }

  function renderFilterChips(analytics) {
    // Sync 3-way type filter buttons
    var typeBtns = [
      { el: $('btnTypeAll'), val: 'all' },
      { el: $('btnTypeExpense'), val: 'expense' },
      { el: $('btnTypeIncome'), val: 'income' }
    ];
    for (var t = 0; t < typeBtns.length; t++) {
      if (!typeBtns[t].el) continue;
      var activeT = ui.typeFilter === typeBtns[t].val;
      typeBtns[t].el.className = 'type-filter-btn' + (activeT ? ' active' : '');
      typeBtns[t].el.setAttribute('aria-selected', activeT ? 'true' : 'false');
    }

    // Expense category chip row (shown when typeFilter is 'all' or 'expense')
    var wrap = $('categoryFilterChips');
    var showExpChips = (ui.typeFilter === 'all' || ui.typeFilter === 'expense');
    wrap.hidden = !showExpChips;

    if (showExpChips) {
      var hiddenList = Store.getHiddenCategories();
      var hiddenMap = {};
      for (var h = 0; h < hiddenList.length; h++) hiddenMap[hiddenList[h]] = true;

      var allExpCats = App.getAllExpenseCategories();
      var allCount = ui.typeFilter === 'expense' ? analytics.count : analytics.allItems.length;
      var html =
        '<button type="button" class="filter-chip' + (ui.selectedCategoryFilter === null ? ' active' : '') + '" data-cat="all" data-filter-type="all">' +
          '<span>الكل</span>' +
          '<span class="chip-count">' + allCount + '</span>' +
        '</button>';

      for (var i = 0; i < allExpCats.length; i++) {
        var cat = allExpCats[i];
        var cnt = analytics.catCounts[cat.id] || 0;
        if (hiddenMap[cat.id] && cnt === 0) continue;
        var active = Boolean(ui.selectedCategoryFilter && ui.selectedCategoryFilter.type === 'expense' && ui.selectedCategoryFilter.category === cat.id);
        html +=
          '<button type="button" class="filter-chip' + (active ? ' active' : '') + '" data-cat="' + App.escapeHtml(cat.id) + '" data-filter-type="expense">' +
            '<span>' + App.escapeHtml(cat.label) + '</span>' +
            (cnt > 0 ? '<span class="chip-count">' + cnt + '</span>' : '') +
          '</button>';
      }
      wrap.innerHTML = html;

      var chips = wrap.querySelectorAll('.filter-chip');
      for (var c = 0; c < chips.length; c++) {
        chips[c].addEventListener('click', function () {
          var cat = this.getAttribute('data-cat');
          if (cat === 'all') {
            ui.selectedCategoryFilter = null;
          } else {
            ui.selectedCategoryFilter = { type: 'expense', category: cat };
          }
          renderAll();
        });
      }
    }

    // Income category chip row (shown when income rows exist and typeFilter is 'all' or 'income')
    var incWrap = $('incomeCategoryFilterChips');
    if (incWrap) {
      var showIncChips = analytics.incomeItems.length > 0 && (ui.typeFilter === 'all' || ui.typeFilter === 'income');
      incWrap.hidden = !showIncChips;
      if (showIncChips) {
        var iHtml = '';
        if (ui.typeFilter === 'income') {
          iHtml +=
            '<button type="button" class="filter-chip' + (ui.selectedCategoryFilter === null ? ' active' : '') + '" data-cat="all" data-filter-type="all">' +
              '<span>كل الدخل</span>' +
              '<span class="chip-count">' + analytics.incomeItems.length + '</span>' +
            '</button>';
        }
        for (var j = 0; j < App.INCOME_CATEGORIES.length; j++) {
          var iCat = App.INCOME_CATEGORIES[j];
          var iCnt = analytics.incomeCounts[iCat.id] || 0;
          var iActive = Boolean(ui.selectedCategoryFilter && ui.selectedCategoryFilter.type === 'income' && ui.selectedCategoryFilter.category === iCat.id);
          iHtml +=
            '<button type="button" class="filter-chip' + (iActive ? ' active' : '') + '" data-cat="' + App.escapeHtml(iCat.id) + '" data-filter-type="income">' +
              '<span>' + App.escapeHtml(iCat.label) + '</span>' +
              (iCnt > 0 ? '<span class="chip-count">' + iCnt + '</span>' : '') +
            '</button>';
        }
        incWrap.innerHTML = iHtml;

        var iChips = incWrap.querySelectorAll('.filter-chip');
        for (var ic = 0; ic < iChips.length; ic++) {
          iChips[ic].addEventListener('click', function () {
            var cat = this.getAttribute('data-cat');
            if (cat === 'all') {
              ui.selectedCategoryFilter = null;
            } else {
              toggleCategoryFilter(cat, 'income');
              return;
            }
            renderAll();
          });
        }
      }
    }
  }

  function renderExpenseList(analytics) {
    var visible = getVisibleEntries(analytics.allItems);
    var isFiltered = ui.typeFilter !== 'all' || ui.selectedCategoryFilter !== null || ui.searchQuery.trim().length > 0;
    var summaryBar = $('filterSummaryBar');

    if (isFiltered) {
      var expSum = 0;
      var incSum = 0;
      for (var s = 0; s < visible.length; s++) {
        if (visible[s].type === 'income') incSum += visible[s].amount;
        else expSum += visible[s].amount;
      }
      var sumPart;
      if (incSum > 0 && expSum > 0) {
        sumPart = 'دخل ' + App.formatEGP(incSum) + ' • مصاريف ' + App.formatEGP(expSum);
      } else if (incSum > 0) {
        sumPart = 'بإجمالي دخل ' + App.formatEGP(incSum);
      } else {
        sumPart = 'بإجمالي ' + App.formatEGP(expSum);
      }
      $('filterSummaryText').textContent =
        'نتائج الفلترة: ' + App.formatEntryCount(visible.length) + ' • ' + sumPart;
      summaryBar.hidden = false;
    } else {
      summaryBar.hidden = true;
    }

    var container = $('expenseList');
    if (analytics.allItems.length === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>' +
          '</div>' +
          '<p class="empty-title">مفيش مصاريف مسجلة في ' + App.escapeHtml(App.formatMonthLabel(ui.selectedMonth)) + '</p>' +
          '<p class="empty-desc">ابدأ سجل مصاريفك اليومية أو الثابتة عشان تتابع صرفك وميزانيتك بسهولة.</p>' +
          '<button type="button" class="btn btn-primary btn-sm" id="btnEmptyAdd">+ ضيف أول مصروف</button>' +
        '</div>';
      var emptyAdd = $('btnEmptyAdd');
      if (emptyAdd) emptyAdd.addEventListener('click', function () { openAddExpenseModal(false); });
      return;
    }

    if (visible.length === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش مصاريف تطابق الفلتر ده</p>' +
          '<p class="empty-desc">جرّب تمسح كلمة البحث أو اختار "الكل" من الفئات.</p>' +
          '<button type="button" class="btn btn-soft btn-sm" id="btnEmptyReset">عرض كل مصاريف الشهر</button>' +
        '</div>';
      var emptyReset = $('btnEmptyReset');
      if (emptyReset) {
        emptyReset.addEventListener('click', function () {
          ui.typeFilter = 'all';
          ui.selectedCategoryFilter = null;
          ui.searchQuery = '';
          $('searchInput').value = '';
          $('btnClearSearch').hidden = true;
          renderAll();
        });
      }
      return;
    }

    var recurringBadgeSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
    var editSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    var delSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';

    var html = '';
    for (var i = 0; i < visible.length; i++) {
      var exp = visible[i];
      var isInc = exp.type === 'income';
      var meta = App.getEntryCategoryMeta(exp.type, exp.category);
      var hasNote = Boolean(exp.note && exp.note.trim());
      var displayTitle = hasNote ? exp.note : meta.label;
      var recTagHtml = '';
      if (exp.isRecurring) {
        var rRule = exp.recurringRuleId ? Store.getRecurringRuleById(exp.recurringRuleId) : null;
        var recShort = App.formatRecurringShortTag(rRule ? rRule.frequency : 'monthly');
        recTagHtml = '<span class="recurring-tag" title="' + App.escapeHtml(recShort) + '">' + recurringBadgeSvg + ' ' + App.escapeHtml(recShort) + '</span>';
      }
      var amountHtml = isInc
        ? '<strong class="expense-amount is-income"><span dir="ltr">+' + App.formatNumber(exp.amount) + '</span> ج.م</strong>'
        : '<strong class="expense-amount">' + App.formatEGP(exp.amount) + '</strong>';

      var metaTint = safeColor(meta.tint, 'rgba(100,116,139,0.14)');
      var metaColor = safeColor(meta.color);
      html +=
        '<div class="expense-item">' +
          '<div class="expense-main">' +
            '<span class="cat-icon-badge" style="background:' + metaTint + '; color:' + metaColor + ';" aria-hidden="true">' + meta.icon + '</span>' +
            '<div class="expense-info">' +
              '<div class="expense-title-line">' +
                '<span class="expense-note' + (hasNote ? '' : ' is-placeholder') + '">' + App.escapeHtml(displayTitle) + '</span>' +
                recTagHtml +
              '</div>' +
              '<div class="expense-meta">' +
                '<span class="expense-cat-pill" style="color:' + metaColor + ';">' + App.escapeHtml(meta.label) + '</span>' +
                '<span>•</span>' +
                '<span>' + App.escapeHtml(App.formatArabicDate(exp.date)) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="expense-side">' +
            amountHtml +
            '<div class="expense-actions">' +
              '<button type="button" class="mini-action-btn edit" data-edit-id="' + App.escapeHtml(exp.id) + '" title="تعديل" aria-label="تعديل العملية">' + editSvg + '</button>' +
              '<button type="button" class="mini-action-btn delete" data-delete-id="' + App.escapeHtml(exp.id) + '" title="مسح" aria-label="مسح العملية">' + delSvg + '</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    }
    container.innerHTML = html;

    var editBtns = container.querySelectorAll('[data-edit-id]');
    for (var e = 0; e < editBtns.length; e++) {
      editBtns[e].addEventListener('click', function () {
        openEditExpenseModal(this.getAttribute('data-edit-id'));
      });
    }

    var delBtns = container.querySelectorAll('[data-delete-id]');
    for (var d = 0; d < delBtns.length; d++) {
      delBtns[d].addEventListener('click', function () {
        openDeleteExpenseConfirm(this.getAttribute('data-delete-id'));
      });
    }
  }

  /* ---------- Reports Tab Rendering ---------- */
  function setActiveView(viewName, fromPopstate) {
    var nextView = (viewName === 'reports') ? 'reports' : 'overview';
    if (nextView === 'reports' && ui.activeView !== 'reports' && !fromPopstate) {
      ensureBackGuard();
    }
    ui.activeView = nextView;
    var isReports = ui.activeView === 'reports';
    $('overviewView').hidden = isReports;
    $('reportsView').hidden = !isReports;
    $('tabOverview').className = 'main-tab-btn' + (!isReports ? ' active' : '');
    $('tabOverview').setAttribute('aria-selected', !isReports ? 'true' : 'false');
    $('tabReports').className = 'main-tab-btn' + (isReports ? ' active' : '');
    $('tabReports').setAttribute('aria-selected', isReports ? 'true' : 'false');
    if (isReports) {
      renderReports();
    }
  }

  function renderReports() {
    var rep = Store.getReportsData(ui.selectedMonth);
    var curLabel = App.formatMonthLabel(ui.selectedMonth);
    var comp = rep.comparison;

    $('repCompSubtitle').textContent = curLabel + ' مقارنة بشهر ' + comp.prevLabel;
    $('repThisMonthLabel').textContent = curLabel;
    $('repThisMonthTotal').textContent = App.formatEGP(comp.currentTotal);
    $('repPrevMonthLabel').textContent = comp.prevLabel;
    $('repPrevMonthTotal').textContent = App.formatEGP(comp.prevTotal);

    var diffSign = comp.diff > 0 ? '+' : (comp.diff < 0 ? '-' : '');
    $('repDiffAmount').innerHTML = '<span dir="ltr">' + diffSign + App.formatNumber(Math.abs(comp.diff)) + '</span> ج.م';

    var pctBadge = $('repDiffPctBadge');
    var diffNote = $('repDiffNote');
    if (comp.prevTotal <= 0 && comp.currentTotal <= 0) {
      pctBadge.className = 'comp-diff-badge is-flat';
      pctBadge.textContent = '0%';
      diffNote.textContent = 'مفيش صرف في الشهرين';
    } else if (comp.prevTotal <= 0) {
      pctBadge.className = 'comp-diff-badge is-up';
      pctBadge.textContent = 'جديد';
      diffNote.textContent = 'مفيش مصاريف مسجلة في ' + comp.prevLabel;
    } else if (comp.diff > 0) {
      pctBadge.className = 'comp-diff-badge is-up';
      pctBadge.textContent = '+' + comp.pctChange + '%';
      diffNote.textContent = 'صرفك زاد عن الشهر اللي فات';
    } else if (comp.diff < 0) {
      pctBadge.className = 'comp-diff-badge is-down';
      pctBadge.textContent = comp.pctChange + '%';
      diffNote.textContent = 'وفّرت عن الشهر اللي فات';
    } else {
      pctBadge.className = 'comp-diff-badge is-flat';
      pctBadge.textContent = '0%';
      diffNote.textContent = 'نفس إجمالي الشهر اللي فات';
    }

    // 1) Last 6 Months SVG Bar Chart
    var navigateToMonth = function (chosenMonth) {
      if (chosenMonth && chosenMonth !== ui.selectedMonth) {
        ui.selectedMonth = chosenMonth;
        ui.selectedCategoryFilter = null;
        renderAll();
      }
    };
    Charts.renderSixMonthBar($('sixMonthChartContainer'), rep.sixMonths, navigateToMonth);

    // 2) Daily Spending SVG Bar Chart
    if (rep.peakDay && rep.peakDay.total > 0) {
      $('dailySpendingMeta').textContent =
        'أعلى يوم صرف: يوم ' + rep.peakDay.day + ' (' + App.formatEGP(rep.peakDay.total) + ') • ' +
        App.formatDaysCount(rep.activeDays) + ' فيها صرف';
    } else {
      $('dailySpendingMeta').textContent = 'توزيع المصاريف على أيام ' + curLabel;
    }
    Charts.renderDailySpendingBar($('dailySpendingChartContainer'), rep.dailySpending, rep.peakDay, curLabel);

    // 3) Income vs Expense Last 6 Months Grouped SVG Bar Chart
    if ($('incomeExpenseBalanceSub') && rep.balance) {
      $('incomeExpenseBalanceSub').innerHTML =
        'الرصيد التراكمي حتى نهاية ' + App.escapeHtml(curLabel) + ': <span dir="ltr">' +
        App.escapeHtml(App.formatNumber(rep.balance.runningBalance)) + '</span> ج.م';
    }
    if ($('incomeExpenseChartContainer')) {
      Charts.renderIncomeExpenseSixMonthBar($('incomeExpenseChartContainer'), rep.sixMonths, navigateToMonth);
    }

    // 4) Top 5 Expenses List
    $('topExpensesSubtitle').textContent = 'أعلى المصاريف قيمة في ' + curLabel;
    var topBox = $('topExpensesList');
    if (rep.topExpenses.length === 0) {
      topBox.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش مصاريف في ' + App.escapeHtml(curLabel) + '</p>' +
          '<p class="empty-desc">لما تسجل مصاريف هتظهر هنا أكبر 5 مصاريف في الشهر.</p>' +
        '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < rep.topExpenses.length; i++) {
      var item = rep.topExpenses[i];
      var exp = item.expense;
      var meta = item.meta;
      var title = (exp.note && exp.note.trim()) ? exp.note : meta.label;
      var topTint = safeColor(meta.tint, 'rgba(100,116,139,0.14)');
      var topColor = safeColor(meta.color);
      html +=
        '<div class="top-expense-row">' +
          '<div class="top-expense-head">' +
            '<div class="top-expense-left">' +
              '<span class="rank-badge' + (i === 0 ? ' rank-1' : '') + '">' + (i + 1) + '</span>' +
              '<span class="cat-icon-badge" style="background:' + topTint + '; color:' + topColor + ';" aria-hidden="true">' + meta.icon + '</span>' +
              '<div class="expense-info">' +
                '<span class="expense-note">' + App.escapeHtml(title) + '</span>' +
                '<div class="expense-meta">' +
                  '<span class="expense-cat-pill" style="color:' + topColor + ';">' + App.escapeHtml(meta.label) + '</span>' +
                  '<span>•</span>' +
                  '<span>' + App.escapeHtml(App.formatArabicDate(exp.date)) + '</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="breakdown-amounts">' +
              '<span class="expense-amount">' + App.formatEGP(exp.amount) + '</span>' +
              '<span class="breakdown-pct">' + item.sharePct + '%</span>' +
            '</div>' +
          '</div>' +
          '<div class="breakdown-bar-track">' +
            '<div class="breakdown-bar-fill" style="width:' + Math.min(100, item.sharePct) + '%; background:' + topColor + ';"></div>' +
          '</div>' +
        '</div>';
    }
    topBox.innerHTML = html;
  }

  function renderAll() {
    var analytics = Store.getMonthAnalytics(ui.selectedMonth);
    var balance = Store.getBalanceData(ui.selectedMonth);
    renderHeaderBadges();
    renderMonthHeader();
    renderHeroAndBudget(analytics, balance);
    renderCategoryBreakdown(analytics);
    renderFilterChips(analytics);
    renderExpenseList(analytics);
    if (ui.activeView === 'reports') {
      renderReports();
    }
  }

  function switchMonth(delta) {
    ui.selectedMonth = App.shiftMonthKey(ui.selectedMonth, delta);
    var spawned = Store.ensureMonthRecurring(ui.selectedMonth);
    renderAll();
    if (spawned > 0 && Store.wasLastSaveOk()) {
      var msg;
      var mLabel = App.formatMonthLabel(ui.selectedMonth);
      if (spawned === 1) {
        msg = 'تم إضافة مصروف ثابت تلقائياً لشهر ' + mLabel;
      } else if (spawned === 2) {
        msg = 'تم إضافة مصروفين ثابتين تلقائياً لشهر ' + mLabel;
      } else {
        msg = 'تم إضافة ' + App.formatExpenseCount(spawned) + ' ثابتة تلقائياً لشهر ' + mLabel;
      }
      showToast(msg, 'success');
    }
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    Store.onSaveError(showStorageErrorToast);

    $('quickEntryForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      submitQuickEntry($('quickEntryInput').value);
    });
    $('quickEntryInput').addEventListener('input', function () {
      if (!$('quickEntryError').hidden) $('quickEntryError').hidden = true;
    });

    $('tabOverview').addEventListener('click', function () { setActiveView('overview'); });
    $('tabReports').addEventListener('click', function () { setActiveView('reports'); });

    $('btnToggleTheme').addEventListener('click', toggleTheme);
    $('btnAddExpenseTop').addEventListener('click', function () { openAddExpenseModal(false); });
    $('btnAddExpenseFab').addEventListener('click', function () { openAddExpenseModal(false); });

    $('btnPrevMonth').addEventListener('click', function () { switchMonth(-1); });
    $('btnNextMonth').addEventListener('click', function () { switchMonth(1); });
    $('btnJumpToday').addEventListener('click', function () {
      ui.selectedMonth = App.getCurrentMonthKey();
      renderAll();
    });

    $('btnOpenBudget').addEventListener('click', openBudgetModal);
    $('budgetForm').addEventListener('submit', handleBudgetFormSubmit);
    $('btnRemoveBudget').addEventListener('click', handleRemoveBudget);

    var budgetScopeRadios = document.querySelectorAll('input[name="budgetScope"]');
    for (var br = 0; br < budgetScopeRadios.length; br++) {
      budgetScopeRadios[br].addEventListener('change', function () {
        if (this.checked) {
          syncBudgetModalForScope(this.value);
        }
      });
    }

    if ($('btnOpenOpeningBalance')) {
      $('btnOpenOpeningBalance').addEventListener('click', openOpeningBalanceModal);
    }
    if ($('openingBalanceForm')) {
      $('openingBalanceForm').addEventListener('submit', handleOpeningBalanceSubmit);
    }

    $('btnOpenRecurring').addEventListener('click', function () {
      renderRecurringModalList();
      openModal('recurringModal');
    });
    $('btnAddRecurringQuick').addEventListener('click', function () {
      closeModal('recurringModal');
      openAddExpenseModal(true);
    });

    $('btnOpenData').addEventListener('click', openDataModal);
    $('btnExportJson').addEventListener('click', handleExportJson);
    if ($('btnShareJson')) {
      $('btnShareJson').addEventListener('click', handleShareJson);
    }
    if ($('btnNudgeExport')) {
      $('btnNudgeExport').addEventListener('click', handleExportJson);
    }
    if ($('btnNudgeDismiss')) {
      $('btnNudgeDismiss').addEventListener('click', function () {
        Store.snoozeBackupNudge(3);
        renderBackupNudgeUI();
        showToast('هنذكّرك تاني بعد 3 أيام', 'success');
      });
    }
    if ($('btnToggleSnapshots')) {
      $('btnToggleSnapshots').addEventListener('click', function () {
        ui.snapshotsExpanded = !ui.snapshotsExpanded;
        $('snapshotsListWrap').hidden = !ui.snapshotsExpanded;
        if (ui.snapshotsExpanded) renderAutoBackupSection();
      });
    }
    if ($('customCatForm')) {
      $('customCatForm').addEventListener('submit', handleCustomCatSubmit);
    }
    if ($('btnCancelCustomCatEdit')) {
      $('btnCancelCustomCatEdit').addEventListener('click', resetCustomCatForm);
    }
    if ($('btnResetLayoutOrder')) {
      $('btnResetLayoutOrder').addEventListener('click', function () {
        ui.layoutOrder = DEFAULT_LAYOUT_ORDER.slice();
        saveLayoutOrder();
        applyCardLayoutOrder();
        renderLayoutOrderList();
        showToast('تم رجوع الشاشة للترتيب الافتراضي', 'success');
      });
    }

    $('btnTriggerImport').addEventListener('click', function () { $('importFileInput').click(); });
    $('importFileInput').addEventListener('change', handleImportFileSelected);
    $('btnImportReplace').addEventListener('click', function () { executeImport('replace'); });
    $('btnImportMerge').addEventListener('click', function () { executeImport('merge'); });
    $('btnImportCancel').addEventListener('click', function () {
      ui.pendingImportData = null;
      $('importPreviewCard').hidden = true;
      $('importFileInput').value = '';
    });
    $('btnClearAllTrigger').addEventListener('click', openClearAllConfirm);

    $('expenseForm').addEventListener('submit', handleExpenseFormSubmit);
    $('expDate').addEventListener('change', function () {
      syncRecurringControlsFromDate(this.value);
      updateRecurringDateHint();
    });
    $('expRecurring').addEventListener('change', updateRecurringDateHint);
    if ($('expRecDayOfMonth')) $('expRecDayOfMonth').addEventListener('input', updateRecurringDateHint);
    if ($('expRecWeekday')) $('expRecWeekday').addEventListener('change', updateRecurringDateHint);
    if ($('expRecYearDay')) $('expRecYearDay').addEventListener('input', updateRecurringDateHint);
    if ($('expRecYearMonth')) $('expRecYearMonth').addEventListener('change', updateRecurringDateHint);

    // Entry modal type switch
    if ($('btnEntryTypeExpense')) {
      $('btnEntryTypeExpense').addEventListener('click', function () {
        if (ui.entryModalType !== 'expense') setEntryModalType('expense');
      });
    }
    if ($('btnEntryTypeIncome')) {
      $('btnEntryTypeIncome').addEventListener('click', function () {
        if (ui.entryModalType !== 'income') setEntryModalType('income');
      });
    }

    // Recurring frequency switch
    var freqBtns = [$('recFreqMonthly'), $('recFreqWeekly'), $('recFreqYearly')];
    for (var f = 0; f < freqBtns.length; f++) {
      if (!freqBtns[f]) continue;
      freqBtns[f].addEventListener('click', function () {
        setEntryModalFrequency(this.getAttribute('data-freq'));
      });
    }

    // 3-way list type filter
    var listTypeBtns = [$('btnTypeAll'), $('btnTypeExpense'), $('btnTypeIncome')];
    for (var lt = 0; lt < listTypeBtns.length; lt++) {
      if (!listTypeBtns[lt]) continue;
      listTypeBtns[lt].addEventListener('click', function () {
        var nextType = this.getAttribute('data-type');
        ui.typeFilter = nextType;
        if (ui.selectedCategoryFilter && nextType !== 'all' && ui.selectedCategoryFilter.type !== nextType) {
          ui.selectedCategoryFilter = null;
        }
        renderAll();
      });
    }

    // Chart mode segmented control
    var chartBtns = [$('btnChartDonut'), $('btnChartBar')];
    for (var i = 0; i < chartBtns.length; i++) {
      chartBtns[i].addEventListener('click', function () {
        var mode = this.getAttribute('data-chart');
        ui.chartMode = mode;
        $('btnChartDonut').className = 'seg-btn' + (mode === 'donut' ? ' active' : '');
        $('btnChartDonut').setAttribute('aria-selected', mode === 'donut' ? 'true' : 'false');
        $('btnChartBar').className = 'seg-btn' + (mode === 'bar' ? ' active' : '');
        $('btnChartBar').setAttribute('aria-selected', mode === 'bar' ? 'true' : 'false');
        renderAll();
      });
    }

    // Search & sort
    $('searchInput').addEventListener('input', function () {
      ui.searchQuery = this.value;
      $('btnClearSearch').hidden = !this.value;
      renderAll();
    });
    $('btnClearSearch').addEventListener('click', function () {
      ui.searchQuery = '';
      $('searchInput').value = '';
      this.hidden = true;
      renderAll();
      $('searchInput').focus();
    });
    $('sortSelect').addEventListener('change', function () {
      ui.sortBy = this.value;
      renderAll();
    });
    $('btnResetListFilters').addEventListener('click', function () {
      ui.typeFilter = 'all';
      ui.selectedCategoryFilter = null;
      ui.searchQuery = '';
      $('searchInput').value = '';
      $('btnClearSearch').hidden = true;
      renderAll();
    });

    // Modal close buttons & backdrop clicks
    var closeBtns = document.querySelectorAll('[data-close-modal]');
    for (var c = 0; c < closeBtns.length; c++) {
      closeBtns[c].addEventListener('click', function () {
        closeModal(this.getAttribute('data-close-modal'));
      });
    }
    var backdrops = document.querySelectorAll('.modal-backdrop');
    for (var b = 0; b < backdrops.length; b++) {
      backdrops[b].addEventListener('click', function (ev) {
        if (ev.target === this) closeModal(this.id);
      });
    }

    // Keyboard shortcuts
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        var openModals = document.querySelectorAll('.modal-backdrop:not([hidden])');
        if (openModals.length > 0) {
          closeModal(openModals[openModals.length - 1].id);
        }
      } else if (ev.altKey && (ev.key === 'n' || ev.key === 'N')) {
        ev.preventDefault();
        openAddExpenseModal(false);
      }
    });

    // Mobile hardware Back button: close top modal or return from Reports -> Overview
    root.addEventListener('popstate', function () {
      var openModals = document.querySelectorAll('.modal-backdrop:not([hidden])');
      if (openModals.length > 0) {
        closeModal(openModals[openModals.length - 1].id);
        var remainingModals = document.querySelectorAll('.modal-backdrop:not([hidden])');
        if (remainingModals.length > 0 || ui.activeView === 'reports') {
          ensureBackGuard();
        }
        return;
      }
      if (ui.activeView === 'reports') {
        setActiveView('overview', true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initRecurringDropdowns();
    ui.layoutOrder = loadLayoutOrder();
    applyCardLayoutOrder();
    bindEvents();
    initSpeechRecognition();
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(function () {});
    }
    if (Backup) {
      Backup.setUIHooks({
        confirmRestore: confirmRestoreViaModal,
        onRestored: function () { renderAll(); },
        onSnapshotsChanged: function () {
          if (!$('dataModal').hidden) renderAutoBackupSection();
        }
      });
      Backup.init();
    }
    Store.ensureRecurringUpTo(ui.selectedMonth);
    renderAll();
  });
})(window);
