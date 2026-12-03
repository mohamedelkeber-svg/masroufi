/* =========================================================
   Masroufi — Main SPA Controller & UI Rendering
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi;
  var Store = App.Store;
  var Parser = App.Parser;
  var Charts = App.Charts;

  var STORAGE_FAIL_MSG = 'التخزين فشل، بياناتك مش اتحفظت. صدّر نسخة احتياطية';

  var ui = {
    selectedMonth: App.getCurrentMonthKey(),
    selectedCategory: 'all',
    searchQuery: '',
    sortBy: 'date_desc',
    chartMode: 'donut',
    activeView: 'overview',
    pendingImportData: null,
    activeModalId: null,
    speechRecognition: null,
    isListening: false
  };

  function $(id) {
    return document.getElementById(id);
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
      var recPart = expNow.isRecurring ? ' (ثابت شهرياً)' : '';
      return 'اتضاف: ' + App.formatEGP(expNow.amount) + ' • ' + currentCategory + notePart + recPart;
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
        if (ok) showToast('تم التراجع عن إضافة المصروف', 'warning');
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

    var catRow = document.createElement('div');
    catRow.className = 'toast-cat-row';
    for (var i = 0; i < App.CATEGORIES.length; i++) {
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
      })(App.CATEGORIES[i]);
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
        amount: parsed.amount,
        category: parsed.category,
        date: parsed.date,
        note: parsed.note,
        isRecurring: parsed.isRecurring
      });

      if (!Store.wasLastSaveOk()) {
        renderAll();
        return false;
      }

      $('quickEntryInput').value = '';
      var expMonth = parsed.date.slice(0, 7);
      if (expMonth !== ui.selectedMonth) {
        ui.selectedMonth = expMonth;
        ui.selectedCategory = 'all';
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
    ui.activeModalId = null;
    document.body.style.overflow = '';
  }

  /* ---------- Category Picker Inside Add/Edit Modal ---------- */
  function buildCategoryPicker(activeCat) {
    var wrap = $('expCategoryPicker');
    var html = '';
    for (var i = 0; i < App.CATEGORIES.length; i++) {
      var cat = App.CATEGORIES[i];
      var isSel = cat.id === activeCat;
      html +=
        '<button type="button" class="cat-pick-btn' + (isSel ? ' active' : '') + '"' +
        ' data-cat="' + App.escapeHtml(cat.id) + '" role="radio" aria-checked="' + (isSel ? 'true' : 'false') + '">' +
          '<span class="cat-icon-badge" style="background:' + cat.tint + '; color:' + cat.color + ';">' + cat.icon + '</span>' +
          '<span>' + App.escapeHtml(cat.label) + '</span>' +
        '</button>';
    }
    wrap.innerHTML = html;
    $('expCategory').value = activeCat;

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

  function updateRecurringDateHint() {
    var dateVal = $('expDate').value;
    var hintEl = $('expRecurringHint');
    if (App.isValidISODate(dateVal)) {
      var dayNum = Number(dateVal.slice(8, 10));
      hintEl.textContent = 'يتضاف تلقائياً يوم ' + dayNum + ' من كل شهر جديد (زي الإيجار أو الاشتراكات)';
    } else {
      hintEl.textContent = 'يتضاف تلقائياً في كل شهر جديد (زي الإيجار أو الاشتراكات)';
    }
  }

  function openAddExpenseModal(defaultRecurring) {
    $('expenseModalTitle').textContent = 'إضافة مصروف جديد';
    $('btnSaveExpense').textContent = 'حفظ المصروف';
    $('expId').value = '';
    $('expAmount').value = '';
    $('expDate').value = App.getLocalTodayISO();
    $('expNote').value = '';
    $('expRecurring').checked = Boolean(defaultRecurring);
    $('expAmountError').hidden = true;
    $('expDateError').hidden = true;
    buildCategoryPicker('أكل');
    updateRecurringDateHint();
    openModal('expenseModal', 'expAmount');
  }

  function openEditExpenseModal(expId) {
    var exp = Store.getExpenseById(expId);
    if (!exp) return;
    $('expenseModalTitle').textContent = 'تعديل المصروف';
    $('btnSaveExpense').textContent = 'حفظ التعديلات';
    $('expId').value = exp.id;
    $('expAmount').value = String(exp.amount);
    $('expDate').value = exp.date;
    $('expNote').value = exp.note || '';
    $('expRecurring').checked = Boolean(exp.isRecurring);
    $('expAmountError').hidden = true;
    $('expDateError').hidden = true;
    buildCategoryPicker(exp.category);
    updateRecurringDateHint();
    openModal('expenseModal', 'expAmount');
  }

  function handleExpenseFormSubmit(ev) {
    ev.preventDefault();
    var amountRaw = parseFloat($('expAmount').value);
    var dateVal = $('expDate').value;
    var categoryVal = $('expCategory').value || 'أخرى';
    var noteVal = $('expNote').value;
    var isRecurring = $('expRecurring').checked;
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

    try {
      var targetMonth = dateVal.slice(0, 7);
      if (editId) {
        Store.updateExpense(editId, {
          amount: amountRaw,
          category: categoryVal,
          date: dateVal,
          note: noteVal,
          isRecurring: isRecurring
        });
        if (Store.wasLastSaveOk()) {
          showToast('تم تعديل المصروف بنجاح', 'success');
        }
      } else {
        Store.addExpense({
          amount: amountRaw,
          category: categoryVal,
          date: dateVal,
          note: noteVal,
          isRecurring: isRecurring
        });
        if (Store.wasLastSaveOk()) {
          showToast(isRecurring ? 'تم إضافة المصروف وتفعيل التكرار الشهري' : 'تم إضافة المصروف بنجاح', 'success');
        }
      }

      closeModal('expenseModal');
      if (targetMonth !== ui.selectedMonth) {
        ui.selectedMonth = targetMonth;
        ui.selectedCategory = 'all';
      }
      renderAll();
    } catch (err) {
      showToast(err.message || 'حصل خطأ أثناء الحفظ', 'error');
    }
  }

  /* ---------- Delete Expense Confirmation ---------- */
  function openDeleteExpenseConfirm(expId) {
    var exp = Store.getExpenseById(expId);
    if (!exp) return;

    clearAllToasts();
    var label = exp.note ? ('"' + exp.note + '"') : exp.category;
    $('confirmTitle').textContent = 'مسح المصروف';
    $('confirmExtraInputWrap').hidden = true;
    var actions = $('confirmActions');
    actions.innerHTML = '';

    if (exp.isRecurring && exp.recurringRuleId) {
      $('confirmMessage').textContent =
        'المصروف ' + label + ' (' + App.formatEGP(exp.amount) + ') مصروف شهري ثابت. تحب تمسحه من شهر ' +
        App.formatMonthLabel(ui.selectedMonth) + ' بس ولا توقّف تكراره في الشهور الجاية كمان؟';

      var btnMonthOnly = document.createElement('button');
      btnMonthOnly.type = 'button';
      btnMonthOnly.className = 'btn btn-soft';
      btnMonthOnly.textContent = 'امسح الشهر ده بس';
      btnMonthOnly.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'single');
        closeModal('confirmModal');
        if (saved) showToast('تم مسح المصروف من الشهر ده بس', 'success');
        renderAll();
      });

      var btnStopAll = document.createElement('button');
      btnStopAll.type = 'button';
      btnStopAll.className = 'btn btn-danger';
      btnStopAll.textContent = 'امسح ووقّف التكرار الشهري';
      btnStopAll.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'stop_recurring');
        closeModal('confirmModal');
        if (saved) showToast('تم المسح وإيقاف التكرار للشهور الجاية', 'success');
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
        'متأكد إنك عايز تمسح مصروف ' + label + ' بقيمة ' + App.formatEGP(exp.amount) + '؟';

      var btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn-danger';
      btnDel.textContent = 'أيوه، امسح المصروف';
      btnDel.addEventListener('click', function () {
        var saved = Store.deleteExpense(expId, 'single');
        closeModal('confirmModal');
        if (saved) showToast('تم مسح المصروف', 'success');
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

  /* ---------- Budget Modal ---------- */
  function openBudgetModal() {
    var budget = Store.getBudgetForMonth(ui.selectedMonth);
    $('budgetAmountInput').value = budget.amount ? String(budget.amount) : '';
    $('budgetError').hidden = true;
    $('budgetScopeMonthLabel').textContent = 'شهر ' + App.formatMonthLabel(ui.selectedMonth) + ' بس';

    var scopeVal = budget.scope === 'month' ? 'month' : 'default';
    var radios = document.querySelectorAll('input[name="budgetScope"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].checked = (radios[i].value === scopeVal);
    }

    $('btnRemoveBudget').hidden = !budget.amount;
    openModal('budgetModal', 'budgetAmountInput');
  }

  function handleBudgetFormSubmit(ev) {
    ev.preventDefault();
    var amt = parseFloat($('budgetAmountInput').value);
    if (!isFinite(amt) || amt <= 0) {
      $('budgetError').textContent = 'اكتب قيمة ميزانية صحيحة أكبر من صفر.';
      $('budgetError').hidden = false;
      return;
    }
    var checked = document.querySelector('input[name="budgetScope"]:checked');
    var scope = checked ? checked.value : 'default';
    var saved = Store.setBudget(amt, scope, ui.selectedMonth);
    closeModal('budgetModal');
    if (saved) {
      showToast(scope === 'month' ? 'تم حفظ ميزانية الشهر ده' : 'تم حفظ الميزانية الشهرية الافتراضية', 'success');
    }
    renderAll();
  }

  function handleRemoveBudget() {
    var budget = Store.getBudgetForMonth(ui.selectedMonth);
    var saved = Store.removeBudget(budget.scope, ui.selectedMonth);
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
          '<p class="empty-desc">لما تضيف إيجار أو اشتراك وتفعّل "مصروف شهري ثابت"، هيظهر هنا ويتضاف أوتوماتيك كل شهر.</p>' +
        '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var meta = App.getCategoryMeta(r.category);
      var title = r.note || meta.label;
      html +=
        '<div class="recurring-rule-item">' +
          '<div class="expense-main">' +
            '<span class="cat-icon-badge" style="background:' + meta.tint + '; color:' + meta.color + ';">' + meta.icon + '</span>' +
            '<div class="expense-info">' +
              '<strong class="expense-note">' + App.escapeHtml(title) + '</strong>' +
              '<span class="recurring-rule-meta">' + App.escapeHtml(meta.label) + ' • يوم ' + r.dayOfMonth + ' كل شهر • من ' + App.formatMonthLabel(r.startMonth) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="expense-side">' +
            '<strong class="expense-amount">' + App.formatEGP(r.amount) + '</strong>' +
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
        if (saved) showToast('تم إيقاف التكرار الشهري للمصروف', 'success');
        renderRecurringModalList();
        renderAll();
      });
    }
  }

  /* ---------- Data Management Modal ---------- */
  function openDataModal() {
    ui.pendingImportData = null;
    $('importPreviewCard').hidden = true;
    $('importFileInput').value = '';
    renderStorageSummary();
    openModal('dataModal');
  }

  function renderStorageSummary() {
    var stats = Store.getStorageStats();
    $('storageSummaryBox').innerHTML =
      '<div class="storage-stat"><strong>' + stats.totalExpenses + '</strong><span>إجمالي المصاريف</span></div>' +
      '<div class="storage-stat"><strong>' + stats.activeRecurring + '</strong><span>مصاريف ثابتة</span></div>' +
      '<div class="storage-stat"><strong dir="ltr">' + stats.sizeKB + ' KB</strong><span>مساحة التخزين</span></div>';
  }

  function handleExportJson() {
    var payload = Store.exportPayload();
    var jsonText = JSON.stringify(payload, null, 2);
    var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'masroufi-backup-' + App.getLocalTodayISO() + '.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('تم تنزيل النسخة الاحتياطية (JSON)', 'success');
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
        'الملف سليم وجاهز للاستيراد: ' + App.formatExpenseCount(res.stats.expensesCount) +
        (res.stats.recurringCount > 0 ? (' + ' + res.stats.recurringCount + ' مصاريف ثابتة') : '') +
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
      'أنت على وشك مسح ' + App.formatExpenseCount(stats.totalExpenses) +
      ' وكل المصاريف الثابتة والميزانيات نهائياً من الجهاز. العملية دي ماينفعش ترجع فيها — يفضّل تاخد نسخة JSON الأول.';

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
      var saved = Store.clearAll();
      ui.selectedCategory = 'all';
      ui.searchQuery = '';
      $('searchInput').value = '';
      closeAllModals();
      renderAll();
      if (saved) showToast('تم مسح كل البيانات بنجاح', 'warning');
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
  function toggleCategoryFilter(catId) {
    ui.selectedCategory = (ui.selectedCategory === catId) ? 'all' : catId;
    renderAll();
  }

  function getVisibleExpenses(monthItems) {
    var q = ui.searchQuery.trim().toLowerCase();
    var filtered = [];
    for (var i = 0; i < monthItems.length; i++) {
      var item = monthItems[i];
      if (ui.selectedCategory !== 'all' && item.category !== ui.selectedCategory) continue;
      if (q) {
        var hay = ((item.note || '') + ' ' + item.category + ' ' + item.amount).toLowerCase();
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
  }

  function renderMonthHeader() {
    $('currentMonthLabel').textContent = App.formatMonthLabel(ui.selectedMonth);
    $('btnJumpToday').hidden = (ui.selectedMonth === App.getCurrentMonthKey());
  }

  function renderHeroAndBudget(analytics) {
    $('monthTotalAmount').textContent = App.formatNumber(analytics.total);
    $('monthExpenseCount').textContent = App.formatExpenseCount(analytics.count);
    $('monthDailyAvg').textContent = App.formatEGP(analytics.dailyAverage);
    $('monthDailyAvgHint').textContent = analytics.avgHint;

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
    Charts.render(
      $('chartContainer'),
      ui.chartMode,
      analytics.breakdown,
      analytics.total,
      ui.selectedCategory,
      toggleCategoryFilter
    );

    var list = $('categoryBreakdownList');
    if (analytics.breakdown.length === 0) {
      list.innerHTML = '';
      return;
    }

    var html = '';
    for (var i = 0; i < analytics.breakdown.length; i++) {
      var item = analytics.breakdown[i];
      var isSel = ui.selectedCategory === item.category;
      html +=
        '<button type="button" class="breakdown-item' + (isSel ? ' is-selected' : '') + '" data-cat="' + App.escapeHtml(item.category) + '">' +
          '<div class="breakdown-row-top">' +
            '<div class="breakdown-cat-info">' +
              '<span class="cat-icon-badge" style="background:' + item.meta.tint + '; color:' + item.meta.color + ';">' + item.meta.icon + '</span>' +
              '<div>' +
                '<span class="breakdown-cat-name">' + App.escapeHtml(item.meta.label) + '</span>' +
                '<span class="breakdown-cat-count">(' + item.count + ')</span>' +
              '</div>' +
            '</div>' +
            '<div class="breakdown-amounts">' +
              '<span class="breakdown-money">' + App.formatEGP(item.amount) + '</span>' +
              '<span class="breakdown-pct">' + item.percentage + '%</span>' +
            '</div>' +
          '</div>' +
          '<div class="breakdown-bar-track">' +
            '<div class="breakdown-bar-fill" style="width:' + Math.min(100, item.percentage) + '%; background:' + item.meta.color + ';"></div>' +
          '</div>' +
        '</button>';
    }
    list.innerHTML = html;

    var btns = list.querySelectorAll('.breakdown-item');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function () {
        toggleCategoryFilter(this.getAttribute('data-cat'));
      });
    }
  }

  function renderFilterChips(analytics) {
    var wrap = $('categoryFilterChips');
    var html =
      '<button type="button" class="filter-chip' + (ui.selectedCategory === 'all' ? ' active' : '') + '" data-cat="all">' +
        '<span>الكل</span>' +
        '<span class="chip-count">' + analytics.count + '</span>' +
      '</button>';

    for (var i = 0; i < App.CATEGORIES.length; i++) {
      var cat = App.CATEGORIES[i];
      var cnt = analytics.catCounts[cat.id] || 0;
      var active = ui.selectedCategory === cat.id;
      html +=
        '<button type="button" class="filter-chip' + (active ? ' active' : '') + '" data-cat="' + App.escapeHtml(cat.id) + '">' +
          '<span>' + App.escapeHtml(cat.label) + '</span>' +
          (cnt > 0 ? '<span class="chip-count">' + cnt + '</span>' : '') +
        '</button>';
    }
    wrap.innerHTML = html;

    var chips = wrap.querySelectorAll('.filter-chip');
    for (var c = 0; c < chips.length; c++) {
      chips[c].addEventListener('click', function () {
        var cat = this.getAttribute('data-cat');
        ui.selectedCategory = cat;
        renderAll();
      });
    }
  }

  function renderExpenseList(analytics) {
    var visible = getVisibleExpenses(analytics.items);
    var isFiltered = ui.selectedCategory !== 'all' || ui.searchQuery.trim().length > 0;
    var summaryBar = $('filterSummaryBar');

    if (isFiltered) {
      var sum = 0;
      for (var s = 0; s < visible.length; s++) sum += visible[s].amount;
      $('filterSummaryText').textContent =
        'نتائج الفلترة: ' + App.formatExpenseCount(visible.length) + ' بإجمالي ' + App.formatEGP(sum);
      summaryBar.hidden = false;
    } else {
      summaryBar.hidden = true;
    }

    var container = $('expenseList');
    if (analytics.items.length === 0) {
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
          ui.selectedCategory = 'all';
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
      var meta = App.getCategoryMeta(exp.category);
      var hasNote = Boolean(exp.note && exp.note.trim());
      var displayTitle = hasNote ? exp.note : meta.label;

      html +=
        '<div class="expense-item">' +
          '<div class="expense-main">' +
            '<span class="cat-icon-badge" style="background:' + meta.tint + '; color:' + meta.color + ';" aria-hidden="true">' + meta.icon + '</span>' +
            '<div class="expense-info">' +
              '<div class="expense-title-line">' +
                '<span class="expense-note' + (hasNote ? '' : ' is-placeholder') + '">' + App.escapeHtml(displayTitle) + '</span>' +
                (exp.isRecurring ? '<span class="recurring-tag" title="مصروف شهري ثابت">' + recurringBadgeSvg + ' ثابت شهرياً</span>' : '') +
              '</div>' +
              '<div class="expense-meta">' +
                '<span class="expense-cat-pill" style="color:' + meta.color + ';">' + App.escapeHtml(meta.label) + '</span>' +
                '<span>•</span>' +
                '<span>' + App.escapeHtml(App.formatArabicDate(exp.date)) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="expense-side">' +
            '<strong class="expense-amount">' + App.formatEGP(exp.amount) + '</strong>' +
            '<div class="expense-actions">' +
              '<button type="button" class="mini-action-btn edit" data-edit-id="' + App.escapeHtml(exp.id) + '" title="تعديل" aria-label="تعديل المصروف">' + editSvg + '</button>' +
              '<button type="button" class="mini-action-btn delete" data-delete-id="' + App.escapeHtml(exp.id) + '" title="مسح" aria-label="مسح المصروف">' + delSvg + '</button>' +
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
  function setActiveView(viewName) {
    ui.activeView = (viewName === 'reports') ? 'reports' : 'overview';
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
    Charts.renderSixMonthBar($('sixMonthChartContainer'), rep.sixMonths, function (chosenMonth) {
      if (chosenMonth && chosenMonth !== ui.selectedMonth) {
        ui.selectedMonth = chosenMonth;
        ui.selectedCategory = 'all';
        renderAll();
      }
    });

    // 2) Daily Spending SVG Bar Chart
    if (rep.peakDay && rep.peakDay.total > 0) {
      $('dailySpendingMeta').textContent =
        'أعلى يوم صرف: يوم ' + rep.peakDay.day + ' (' + App.formatEGP(rep.peakDay.total) + ') • ' +
        App.formatDaysCount(rep.activeDays) + ' فيها صرف';
    } else {
      $('dailySpendingMeta').textContent = 'توزيع المصاريف على أيام ' + curLabel;
    }
    Charts.renderDailySpendingBar($('dailySpendingChartContainer'), rep.dailySpending, rep.peakDay, curLabel);

    // 3) Top 5 Expenses List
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
      html +=
        '<div class="top-expense-row">' +
          '<div class="top-expense-head">' +
            '<div class="top-expense-left">' +
              '<span class="rank-badge' + (i === 0 ? ' rank-1' : '') + '">' + (i + 1) + '</span>' +
              '<span class="cat-icon-badge" style="background:' + meta.tint + '; color:' + meta.color + ';" aria-hidden="true">' + meta.icon + '</span>' +
              '<div class="expense-info">' +
                '<span class="expense-note">' + App.escapeHtml(title) + '</span>' +
                '<div class="expense-meta">' +
                  '<span class="expense-cat-pill" style="color:' + meta.color + ';">' + App.escapeHtml(meta.label) + '</span>' +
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
            '<div class="breakdown-bar-fill" style="width:' + Math.min(100, item.sharePct) + '%; background:' + meta.color + ';"></div>' +
          '</div>' +
        '</div>';
    }
    topBox.innerHTML = html;
  }

  function renderAll() {
    var analytics = Store.getMonthAnalytics(ui.selectedMonth);
    renderHeaderBadges();
    renderMonthHeader();
    renderHeroAndBudget(analytics);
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
    $('expDate').addEventListener('change', updateRecurringDateHint);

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
      ui.selectedCategory = 'all';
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
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindEvents();
    initSpeechRecognition();
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(function () {});
    }
    Store.ensureMonthRecurring(ui.selectedMonth);
    renderAll();
  });
})(window);
