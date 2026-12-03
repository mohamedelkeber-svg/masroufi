/* =========================================================
   Masroufi — Constants, Categories & Formatting Utilities
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi = root.Masroufi || {};

  App.STORAGE_KEY = 'masroufi_data_v1';
  App.THEME_KEY = 'masroufi_theme_v1';
  App.SCHEMA_VERSION = 1;

  App.MONTH_NAMES = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر'
  ];

  App.WEEKDAY_NAMES = [
    'الأحد',
    'الإثنين',
    'الثلاثاء',
    'الأربعاء',
    'الخميس',
    'الجمعة',
    'السبت'
  ];

  App.CATEGORIES = [
    {
      id: 'أكل',
      label: 'أكل',
      color: '#F59E0B',
      tint: 'rgba(245, 158, 11, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="3" x2="7" y2="21"/><line x1="5" y1="3" x2="5" y2="9"/><line x1="9" y1="3" x2="9" y2="9"/><line x1="5" y1="9" x2="9" y2="9"/><path d="M16 3v18"/><path d="M16 3c2.5 1 3 4 3 7h-3"/></svg>'
    },
    {
      id: 'مواصلات',
      label: 'مواصلات',
      color: '#3B82F6',
      tint: 'rgba(59, 130, 246, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="10" width="18" height="7" rx="2"/><path d="M5 10l2-5h10l2 5"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="16.5" cy="17.5" r="2"/></svg>'
    },
    {
      id: 'فواتير',
      label: 'فواتير',
      color: '#EF4444',
      tint: 'rgba(239, 68, 68, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>'
    },
    {
      id: 'تسوق',
      label: 'تسوق',
      color: '#8B5CF6',
      tint: 'rgba(139, 92, 246, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="13" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>'
    },
    {
      id: 'صحة',
      label: 'صحة',
      color: '#10B981',
      tint: 'rgba(16, 185, 129, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>'
    },
    {
      id: 'ترفيه',
      label: 'ترفيه',
      color: '#EC4899',
      tint: 'rgba(236, 72, 153, 0.16)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 3 14.8 8.8 21 9.6 16.5 14 17.6 20.2 12 17.2 6.4 20.2 7.5 14 3 9.6 9.2 8.8 12 3"/></svg>'
    },
    {
      id: 'أخرى',
      label: 'أخرى',
      color: '#64748B',
      tint: 'rgba(100, 116, 139, 0.18)',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18" cy="12" r="2"/></svg>'
    }
  ];

  App.CATEGORY_MAP = {};
  for (var i = 0; i < App.CATEGORIES.length; i++) {
    App.CATEGORY_MAP[App.CATEGORIES[i].id] = App.CATEGORIES[i];
  }

  App.getCategoryMeta = function (catId) {
    return App.CATEGORY_MAP[catId] || App.CATEGORY_MAP['أخرى'];
  };

  App.isValidCategory = function (catId) {
    return Boolean(App.CATEGORY_MAP[catId]);
  };

  App.pad2 = function (num) {
    return num < 10 ? '0' + num : String(num);
  };

  App.getLocalTodayISO = function () {
    var d = new Date();
    return d.getFullYear() + '-' + App.pad2(d.getMonth() + 1) + '-' + App.pad2(d.getDate());
  };

  App.getCurrentMonthKey = function () {
    return App.getLocalTodayISO().slice(0, 7);
  };

  App.isValidISODate = function (str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
    var parts = str.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var check = new Date(y, m - 1, d);
    return check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d;
  };

  App.isValidMonthKey = function (str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}$/.test(str)) return false;
    var m = Number(str.slice(5, 7));
    return m >= 1 && m <= 12;
  };

  App.parseMonthKey = function (monthKey) {
    var parts = monthKey.split('-');
    return {
      year: Number(parts[0]),
      month: Number(parts[1]) // 1..12
    };
  };

  App.shiftMonthKey = function (monthKey, delta) {
    var parsed = App.parseMonthKey(monthKey);
    var dt = new Date(parsed.year, parsed.month - 1 + delta, 1);
    return dt.getFullYear() + '-' + App.pad2(dt.getMonth() + 1);
  };

  App.daysInMonth = function (monthKey) {
    var parsed = App.parseMonthKey(monthKey);
    return new Date(parsed.year, parsed.month, 0).getDate();
  };

  App.clampDayToMonth = function (monthKey, day) {
    var maxDay = App.daysInMonth(monthKey);
    var safeDay = Math.max(1, Math.min(Number(day) || 1, maxDay));
    return monthKey + '-' + App.pad2(safeDay);
  };

  App.formatMonthLabel = function (monthKey) {
    var parsed = App.parseMonthKey(monthKey);
    return App.MONTH_NAMES[parsed.month - 1] + ' ' + parsed.year;
  };

  App.formatArabicDate = function (isoDate) {
    if (!App.isValidISODate(isoDate)) return isoDate || '';
    var parts = isoDate.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    var dt = new Date(y, m - 1, d);
    var today = App.getLocalTodayISO();
    if (isoDate === today) {
      return 'النهاردة • ' + d + ' ' + App.MONTH_NAMES[m - 1];
    }
    var yest = new Date();
    yest.setDate(yest.getDate() - 1);
    var yestISO = yest.getFullYear() + '-' + App.pad2(yest.getMonth() + 1) + '-' + App.pad2(yest.getDate());
    if (isoDate === yestISO) {
      return 'إمبارح • ' + d + ' ' + App.MONTH_NAMES[m - 1];
    }
    return App.WEEKDAY_NAMES[dt.getDay()] + ' ' + d + ' ' + App.MONTH_NAMES[m - 1];
  };

  App.formatNumber = function (value, forceDecimals) {
    var num = Number(value) || 0;
    var rounded = Math.round(num * 100) / 100;
    var hasFraction = Math.abs(rounded % 1) > 0.0001;
    var fixed = (forceDecimals || hasFraction) ? Math.abs(rounded).toFixed(2) : String(Math.round(Math.abs(rounded)));
    var parts = fixed.split('.');
    var intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var sign = rounded < 0 ? '-' : '';
    return parts.length > 1 ? (sign + intPart + '.' + parts[1]) : (sign + intPart);
  };

  App.formatEGP = function (value) {
    return App.formatNumber(value) + ' ج.م';
  };

  App.formatExpenseCount = function (count) {
    if (count === 0) return '0 مصاريف';
    if (count === 1) return 'مصروف واحد';
    if (count === 2) return 'مصروفين';
    if (count >= 3 && count <= 10) return count + ' مصاريف';
    return count + ' مصروف';
  };

  App.formatDaysCount = function (days) {
    if (days === 1) return 'يوم واحد';
    if (days === 2) return 'يومين';
    if (days >= 3 && days <= 10) return days + ' أيام';
    return days + ' يوم';
  };

  App.escapeHtml = function (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  App.createId = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  };
})(window);
