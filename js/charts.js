/* =========================================================
   Masroufi — Offline SVG Donut & Horizontal Bar Charts
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi = root.Masroufi || {};

  function safeColor(val, fallback) {
    if (App.isSafeCssColor && App.isSafeCssColor(val)) {
      return val.trim();
    }
    return fallback || '#64748B';
  }

  function renderDonut(container, breakdown, total, selectedCategory, onSelectCategory) {
    var size = 220;
    var cx = size / 2;
    var cy = size / 2;
    var radius = 78;
    var circumference = 2 * Math.PI * radius;

    var activeItem = null;
    if (selectedCategory && selectedCategory !== 'all') {
      for (var k = 0; k < breakdown.length; k++) {
        if (breakdown[k].category === selectedCategory) {
          activeItem = breakdown[k];
          break;
        }
      }
    }

    var centerTitle = activeItem ? activeItem.meta.label : 'إجمالي الشهر';
    var centerValue = activeItem ? App.formatNumber(activeItem.amount) : App.formatNumber(total);
    var centerSub = activeItem ? (activeItem.percentage + '% • ج.م') : 'ج.م';

    var segmentsSvg = '';
    var offset = 0;

    if (breakdown.length === 1) {
      var single = breakdown[0];
      var isSingleActive = selectedCategory === single.category;
      var singleColor = safeColor(single.meta.color);
      segmentsSvg = '<circle class="donut-segment' + (isSingleActive ? ' is-active' : '') + '"' +
        ' data-cat="' + App.escapeHtml(single.category) + '"' +
        ' cx="' + cx + '" cy="' + cy + '" r="' + radius + '"' +
        ' fill="transparent" stroke="' + singleColor + '" stroke-width="24">' +
        '<title>' + App.escapeHtml(single.meta.label) + ': ' + App.formatEGP(single.amount) + ' (' + single.percentage + '%)</title>' +
        '</circle>';
    } else {
      for (var i = 0; i < breakdown.length; i++) {
        var item = breakdown[i];
        var ratio = total > 0 ? (item.amount / total) : 0;
        var segLen = ratio * circumference;
        var gap = breakdown.length > 1 ? Math.min(3, segLen * 0.25) : 0;
        var dashLen = Math.max(2, segLen - gap);
        var isActive = selectedCategory === item.category;
        var opacity = (selectedCategory && selectedCategory !== 'all' && !isActive) ? '0.35' : '1';
        var itemColor = safeColor(item.meta.color);

        segmentsSvg += '<circle class="donut-segment' + (isActive ? ' is-active' : '') + '"' +
          ' data-cat="' + App.escapeHtml(item.category) + '"' +
          ' cx="' + cx + '" cy="' + cy + '" r="' + radius + '"' +
          ' fill="transparent"' +
          ' stroke="' + itemColor + '"' +
          ' stroke-width="24"' +
          ' stroke-dasharray="' + dashLen.toFixed(2) + ' ' + circumference.toFixed(2) + '"' +
          ' stroke-dashoffset="' + (-offset).toFixed(2) + '"' +
          ' style="opacity:' + opacity + ';"' +
          ' transform="rotate(-90 ' + cx + ' ' + cy + ')">' +
          '<title>' + App.escapeHtml(item.meta.label) + ': ' + App.formatEGP(item.amount) + ' (' + item.percentage + '%)</title>' +
          '</circle>';

        offset += segLen;
      }
    }

    container.innerHTML =
      '<div class="donut-wrap">' +
        '<svg class="donut-svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="رسم دائري لتوزيع المصاريف حسب الفئة">' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + radius + '" fill="transparent" stroke="var(--bg-subtle)" stroke-width="24"></circle>' +
          segmentsSvg +
          '<text x="' + cx + '" y="' + (cy - 18) + '" text-anchor="middle" class="donut-center-label">' + App.escapeHtml(centerTitle) + '</text>' +
          '<text x="' + cx + '" y="' + (cy + 8) + '" text-anchor="middle" class="donut-center-amount" direction="ltr">' + App.escapeHtml(centerValue) + '</text>' +
          '<text x="' + cx + '" y="' + (cy + 30) + '" text-anchor="middle" class="donut-center-sub">' + App.escapeHtml(centerSub) + '</text>' +
        '</svg>' +
      '</div>';

    var segs = container.querySelectorAll('.donut-segment');
    for (var s = 0; s < segs.length; s++) {
      segs[s].addEventListener('click', function () {
        var cat = this.getAttribute('data-cat');
        if (onSelectCategory) onSelectCategory(cat);
      });
    }
  }

  function renderBar(container, breakdown, selectedCategory, onSelectCategory) {
    var maxAmt = breakdown.length > 0 ? breakdown[0].amount : 1;
    var html = '<div class="bar-chart-wrap" role="img" aria-label="رسم أعمدة لتوزيع المصاريف حسب الفئة">';

    for (var i = 0; i < breakdown.length; i++) {
      var item = breakdown[i];
      var pctOfMax = maxAmt > 0 ? Math.max(4, (item.amount / maxAmt) * 100) : 0;
      var isActive = selectedCategory === item.category;
      var barColor = safeColor(item.meta.color);
      html +=
        '<div class="bar-row' + (isActive ? ' is-active' : '') + '" data-cat="' + App.escapeHtml(item.category) + '" tabindex="0" role="button">' +
          '<span class="bar-cat-label">' + App.escapeHtml(item.meta.label) + '</span>' +
          '<div class="bar-track">' +
            '<div class="bar-fill" style="width:' + pctOfMax.toFixed(1) + '%; background:' + barColor + ';"></div>' +
          '</div>' +
          '<span class="bar-val">' + item.percentage + '%</span>' +
        '</div>';
    }
    html += '</div>';
    container.innerHTML = html;

    var rows = container.querySelectorAll('.bar-row');
    for (var r = 0; r < rows.length; r++) {
      rows[r].addEventListener('click', function () {
        var cat = this.getAttribute('data-cat');
        if (onSelectCategory) onSelectCategory(cat);
      });
      rows[r].addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          var cat = this.getAttribute('data-cat');
          if (onSelectCategory) onSelectCategory(cat);
        }
      });
    }
  }

  function compactVal(v) {
    if (!v || v <= 0) return '0';
    if (v >= 1000000) return (Math.round((v / 1000000) * 10) / 10) + 'M';
    if (v >= 1000) return (Math.round((v / 1000) * 10) / 10) + 'k';
    return String(Math.round(v));
  }

  function renderSixMonthBar(container, sixMonths, onSelectMonth) {
    if (!sixMonths || sixMonths.length === 0) {
      container.innerHTML = '';
      return;
    }

    var maxTotal = 0;
    for (var i = 0; i < sixMonths.length; i++) {
      if (sixMonths[i].total > maxTotal) maxTotal = sixMonths[i].total;
    }
    if (maxTotal <= 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش مصاريف في آخر 6 شهور</p>' +
          '<p class="empty-desc">أول ما تضيف مصاريف، هيظهر هنا رسم بياني لمقارنة آخر 6 شهور.</p>' +
        '</div>';
      return;
    }

    var W = 560;
    var H = 225;
    var padTop = 30;
    var padBottom = 38;
    var padX = 16;
    var plotH = H - padTop - padBottom;
    var plotW = W - (padX * 2);
    var slotW = plotW / sixMonths.length;
    var barW = Math.min(48, slotW * 0.56);

    var gridSvg = '';
    for (var g = 0; g <= 2; g++) {
      var gy = padTop + (plotH * g / 2);
      gridSvg += '<line x1="' + padX + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padX) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="' + (g === 2 ? '0' : '4 4') + '"></line>';
    }

    var barsSvg = '';
    for (var idx = 0; idx < sixMonths.length; idx++) {
      var m = sixMonths[idx];
      var centerX = padX + (slotW * idx) + (slotW / 2);
      var bx = centerX - (barW / 2);
      var bh = m.total > 0 ? Math.max(8, (m.total / maxTotal) * plotH) : 3;
      var by = padTop + plotH - bh;
      var fill = m.isSelected ? 'var(--primary)' : 'var(--border-strong)';
      var cls = 'svg-bar-group' + (m.isSelected ? ' is-selected' : '');

      barsSvg +=
        '<g class="' + cls + '" data-month="' + App.escapeHtml(m.monthKey) + '" tabindex="0" role="button" aria-label="' + App.escapeHtml(m.fullLabel + ': ' + App.formatEGP(m.total)) + '">' +
          '<title>' + App.escapeHtml(m.fullLabel) + ': ' + App.escapeHtml(App.formatEGP(m.total)) + '</title>' +
          '<rect class="svg-bar-rect" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="7" fill="' + fill + '"></rect>' +
          '<text x="' + centerX.toFixed(1) + '" y="' + (by - 8).toFixed(1) + '" text-anchor="middle" class="svg-val-label' + (m.isSelected ? ' is-selected' : '') + '" direction="ltr">' + App.escapeHtml(compactVal(m.total)) + '</text>' +
          '<text x="' + centerX.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" class="svg-axis-label' + (m.isSelected ? ' is-selected' : '') + '">' + App.escapeHtml(m.shortLabel) + '</text>' +
        '</g>';
    }

    container.innerHTML =
      '<div class="svg-chart-box">' +
        '<svg class="report-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="إجمالي المصاريف لآخر 6 شهور">' +
          gridSvg +
          barsSvg +
        '</svg>' +
      '</div>';

    if (onSelectMonth) {
      var groups = container.querySelectorAll('.svg-bar-group');
      for (var s = 0; s < groups.length; s++) {
        groups[s].addEventListener('click', function () {
          onSelectMonth(this.getAttribute('data-month'));
        });
        groups[s].addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onSelectMonth(this.getAttribute('data-month'));
          }
        });
      }
    }
  }

  function renderDailySpendingBar(container, dailySpending, peakDay, monthLabel) {
    if (!dailySpending || dailySpending.length === 0 || !peakDay || peakDay.total <= 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش صرف يومي مسجل في ' + App.escapeHtml(monthLabel || 'الشهر ده') + '</p>' +
          '<p class="empty-desc">لما تسجل مصاريف في الشهر ده هيظهر توزيع الصرف لكل يوم هنا.</p>' +
        '</div>';
      return;
    }

    var maxTotal = peakDay.total;
    var W = 560;
    var H = 195;
    var padTop = 24;
    var padBottom = 30;
    var padX = 12;
    var plotH = H - padTop - padBottom;
    var plotW = W - (padX * 2);
    var count = dailySpending.length;
    var slotW = plotW / count;
    var barW = Math.max(5, slotW * 0.68);

    var gridSvg = '';
    for (var g = 0; g <= 2; g++) {
      var gy = padTop + (plotH * g / 2);
      gridSvg += '<line x1="' + padX + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padX) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="' + (g === 2 ? '0' : '3 4') + '"></line>';
    }

    var dayByNum = {};
    var barsSvg = '';
    for (var i = 0; i < count; i++) {
      var d = dailySpending[i];
      dayByNum[d.day] = d;
      var slotX = padX + (slotW * i);
      var centerX = slotX + (slotW / 2);
      var bx = centerX - (barW / 2);
      var isPeak = d.day === peakDay.day && d.total > 0;
      var bh = d.total > 0 ? Math.max(5, (d.total / maxTotal) * plotH) : 2.5;
      var by = padTop + plotH - bh;
      var fill = d.total <= 0 ? 'var(--border)' : (isPeak ? 'var(--warning)' : 'var(--accent)');
      var tip = 'يوم ' + d.day + ' ' + (monthLabel || '') + ': ' + App.formatEGP(d.total) + (d.count > 0 ? (' (' + App.formatExpenseCount(d.count) + ')') : ' (بدون مصاريف)');

      barsSvg +=
        '<g class="svg-day-bar' + (isPeak ? ' is-active-day' : '') + '" data-day="' + d.day + '" tabindex="0" role="button" aria-label="' + App.escapeHtml(tip) + '">' +
          '<title>' + App.escapeHtml(tip) + '</title>' +
          '<rect class="svg-day-hit" x="' + slotX.toFixed(1) + '" y="' + padTop + '" width="' + slotW.toFixed(1) + '" height="' + plotH + '" fill="transparent"></rect>' +
          '<rect class="svg-day-rect" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + fill + '"></rect>' +
        '</g>';

      if (d.day === 1 || (d.day % 5 === 0 && (count - d.day) >= 3) || d.day === count) {
        barsSvg += '<text x="' + centerX.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" class="svg-axis-label' + (isPeak ? ' is-selected' : '') + '" direction="ltr">' + d.day + '</text>';
      }
    }

    var defaultInfo = 'اضغط على أي يوم لمعرفة تفاصيله • الأعلى: يوم ' + peakDay.day + ' (' + App.formatEGP(peakDay.total) + ')';
    container.innerHTML =
      '<div class="daily-tap-readout" aria-live="polite">' + App.escapeHtml(defaultInfo) + '</div>' +
      '<div class="svg-chart-box">' +
        '<svg class="report-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="رسم بياني للصرف اليومي خلال الشهر">' +
          gridSvg +
          barsSvg +
        '</svg>' +
      '</div>';

    var readout = container.querySelector('.daily-tap-readout');
    var dayGroups = container.querySelectorAll('.svg-day-bar');
    function selectDay(dayNum) {
      var info = dayByNum[dayNum];
      if (!info || !readout) return;
      for (var k = 0; k < dayGroups.length; k++) {
        var isMatch = Number(dayGroups[k].getAttribute('data-day')) === dayNum;
        dayGroups[k].classList.toggle('is-active-day', isMatch);
      }
      readout.textContent =
        'يوم ' + info.day + ' ' + (monthLabel || '') + ': ' +
        App.formatEGP(info.total) +
        (info.count > 0 ? (' • ' + App.formatExpenseCount(info.count)) : ' • مفيش مصاريف في اليوم ده');
    }

    for (var dg = 0; dg < dayGroups.length; dg++) {
      dayGroups[dg].addEventListener('click', function () {
        selectDay(Number(this.getAttribute('data-day')));
      });
      dayGroups[dg].addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectDay(Number(this.getAttribute('data-day')));
        }
      });
    }
  }

  function renderIncomeExpenseSixMonthBar(container, sixMonths, onSelectMonth) {
    if (!sixMonths || sixMonths.length === 0) {
      container.innerHTML = '';
      return;
    }

    var maxTotal = 0;
    for (var i = 0; i < sixMonths.length; i++) {
      var inc = Number(sixMonths[i].incomeTotal) || 0;
      var exp = Number(sixMonths[i].expenseTotal !== undefined ? sixMonths[i].expenseTotal : sixMonths[i].total) || 0;
      if (inc > maxTotal) maxTotal = inc;
      if (exp > maxTotal) maxTotal = exp;
    }

    if (maxTotal <= 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">مفيش دخل أو مصاريف في آخر 6 شهور</p>' +
          '<p class="empty-desc">أول ما تسجل دخل ومصاريف، هتظهر هنا مقارنة الدخل بالمصروف لكل شهر.</p>' +
        '</div>';
      return;
    }

    var W = 560;
    var H = 235;
    var padTop = 30;
    var padBottom = 38;
    var padX = 16;
    var plotH = H - padTop - padBottom;
    var plotW = W - (padX * 2);
    var slotW = plotW / sixMonths.length;
    var barGap = 5;
    var barW = Math.min(24, (slotW * 0.66 - barGap) / 2);

    var gridSvg = '';
    for (var g = 0; g <= 2; g++) {
      var gy = padTop + (plotH * g / 2);
      gridSvg += '<line x1="' + padX + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padX) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="' + (g === 2 ? '0' : '4 4') + '"></line>';
    }

    var barsSvg = '';
    for (var idx = 0; idx < sixMonths.length; idx++) {
      var m = sixMonths[idx];
      var mInc = Number(m.incomeTotal) || 0;
      var mExp = Number(m.expenseTotal !== undefined ? m.expenseTotal : m.total) || 0;
      var centerX = padX + (slotW * idx) + (slotW / 2);
      var pairW = (barW * 2) + barGap;
      var incX = centerX - (pairW / 2);
      var expX = incX + barW + barGap;

      var incH = mInc > 0 ? Math.max(7, (mInc / maxTotal) * plotH) : 3;
      var expH = mExp > 0 ? Math.max(7, (mExp / maxTotal) * plotH) : 3;
      var incY = padTop + plotH - incH;
      var expY = padTop + plotH - expH;

      var cls = 'svg-bar-group' + (m.isSelected ? ' is-selected' : '');
      var tip = m.fullLabel + ' • الدخل: ' + App.formatEGP(mInc) + ' • المصروف: ' + App.formatEGP(mExp);
      var highlightBg = m.isSelected
        ? '<rect x="' + (centerX - (slotW * 0.44)).toFixed(1) + '" y="' + (padTop - 8) + '" width="' + (slotW * 0.88).toFixed(1) + '" height="' + (plotH + 14) + '" rx="10" fill="var(--primary-soft)"></rect>'
        : '';

      barsSvg +=
        '<g class="' + cls + '" data-month="' + App.escapeHtml(m.monthKey) + '" tabindex="0" role="button" aria-label="' + App.escapeHtml(tip) + '">' +
          '<title>' + App.escapeHtml(tip) + '</title>' +
          highlightBg +
          '<rect class="svg-bar-rect" x="' + incX.toFixed(1) + '" y="' + incY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + incH.toFixed(1) + '" rx="5" fill="var(--success)"></rect>' +
          '<rect class="svg-bar-rect" x="' + expX.toFixed(1) + '" y="' + expY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + expH.toFixed(1) + '" rx="5" fill="var(--accent)"></rect>' +
          (mInc > 0 ? '<text x="' + (incX + barW / 2).toFixed(1) + '" y="' + (incY - 6).toFixed(1) + '" text-anchor="middle" class="svg-val-label svg-val-income" direction="ltr">' + App.escapeHtml(compactVal(mInc)) + '</text>' : '') +
          (mExp > 0 ? '<text x="' + (expX + barW / 2).toFixed(1) + '" y="' + (expY - 6).toFixed(1) + '" text-anchor="middle" class="svg-val-label" direction="ltr">' + App.escapeHtml(compactVal(mExp)) + '</text>' : '') +
          '<text x="' + centerX.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" class="svg-axis-label' + (m.isSelected ? ' is-selected' : '') + '">' + App.escapeHtml(m.shortLabel) + '</text>' +
        '</g>';
    }

    container.innerHTML =
      '<div class="chart-legend">' +
        '<span class="legend-item"><span class="legend-dot legend-income"></span>الدخل</span>' +
        '<span class="legend-item"><span class="legend-dot legend-expense"></span>المصروف</span>' +
      '</div>' +
      '<div class="svg-chart-box">' +
        '<svg class="report-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="الدخل مقابل المصروف لآخر 6 شهور">' +
          gridSvg +
          barsSvg +
        '</svg>' +
      '</div>';

    if (onSelectMonth) {
      var groups = container.querySelectorAll('.svg-bar-group');
      for (var s = 0; s < groups.length; s++) {
        groups[s].addEventListener('click', function () {
          onSelectMonth(this.getAttribute('data-month'));
        });
        groups[s].addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onSelectMonth(this.getAttribute('data-month'));
          }
        });
      }
    }
  }

  App.Charts = {
    render: function (container, mode, breakdown, total, selectedCategory, onSelectCategory) {
      if (!breakdown || breakdown.length === 0 || total <= 0) {
        container.innerHTML =
          '<div class="empty-state">' +
            '<div class="empty-icon" aria-hidden="true">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 3"/></svg>' +
            '</div>' +
            '<p class="empty-title">مفيش بيانات للرسم لسه</p>' +
            '<p class="empty-desc">ضيف أول مصروف في الشهر ده وهتشوف التوزيع والرسوم البيانية فوراً.</p>' +
          '</div>';
        return;
      }

      if (mode === 'bar') {
        renderBar(container, breakdown, selectedCategory, onSelectCategory);
      } else {
        renderDonut(container, breakdown, total, selectedCategory, onSelectCategory);
      }
    },
    renderSixMonthBar: renderSixMonthBar,
    renderDailySpendingBar: renderDailySpendingBar,
    renderIncomeExpenseSixMonthBar: renderIncomeExpenseSixMonthBar
  };
})(window);
