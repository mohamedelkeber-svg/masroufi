/* =========================================================
   Masroufi — Pure Egyptian Arabic One-Line Expense Parser
   Zero DOM / Zero Store side effects; loaded before app.js
   ========================================================= */
(function (root) {
  'use strict';

  var App = root.Masroufi = root.Masroufi || {};

  /* ---------- Arabic Text & Digit Normalization ---------- */
  function toAsciiDigits(str) {
    return String(str || '')
      .replace(/[\u0660-\u0669]/g, function (ch) {
        return String(ch.charCodeAt(0) - 0x0660);
      })
      .replace(/[\u06F0-\u06F9]/g, function (ch) {
        return String(ch.charCodeAt(0) - 0x06F0);
      })
      .replace(/\u066B/g, '.')
      .replace(/\u066C/g, ',');
  }

  function normalizeArabic(str) {
    return toAsciiDigits(str)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip tashkeel & tatweel
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .toLowerCase();
  }

  function stripOuterPunct(str) {
    return String(str || '').replace(/^[\s.,،؛:!؟()[\]{}"'«»\-–—]+|[\s.,،؛:!؟()[\]{}"'«»\-–—]+$/g, '');
  }

  function stemWord(normWord) {
    var w = stripOuterPunct(normWord);
    if (!w) return '';
    if (w.length > 4 && (w.slice(0, 3) === 'وال' || w.slice(0, 3) === 'بال' || w.slice(0, 3) === 'كال' || w.slice(0, 3) === 'فال')) {
      return w.slice(3);
    }
    if (w.length > 3 && (w.slice(0, 2) === 'ال' || w.slice(0, 2) === 'لل')) {
      return w.slice(2);
    }
    return w;
  }

  function shiftDaysISO(isoDate, deltaDays) {
    var parts = String(isoDate).split('-');
    var dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + deltaDays);
    return dt.getFullYear() + '-' + App.pad2(dt.getMonth() + 1) + '-' + App.pad2(dt.getDate());
  }

  /* ---------- Spoken Egyptian Arabic Number Lexicon ---------- */
  var SPOKEN_VALUES = {
    // Units 1..9
    'واحد': { val: 1, kind: 'unit' },
    'واحده': { val: 1, kind: 'unit' },
    'اتنين': { val: 2, kind: 'unit' },
    'اثنين': { val: 2, kind: 'unit' },
    'اتنان': { val: 2, kind: 'unit' },
    'اثنان': { val: 2, kind: 'unit' },
    'تلاته': { val: 3, kind: 'unit' },
    'ثلاثه': { val: 3, kind: 'unit' },
    'تلات': { val: 3, kind: 'unit' },
    'ثلاث': { val: 3, kind: 'unit' },
    'تلت': { val: 3, kind: 'unit_mult' },
    'اربعه': { val: 4, kind: 'unit' },
    'اربع': { val: 4, kind: 'unit' },
    'خمسه': { val: 5, kind: 'unit' },
    'خمس': { val: 5, kind: 'unit' },
    'سته': { val: 6, kind: 'unit' },
    'ست': { val: 6, kind: 'unit' },
    'سبعه': { val: 7, kind: 'unit' },
    'سبع': { val: 7, kind: 'unit' },
    'تمانيه': { val: 8, kind: 'unit' },
    'ثمانيه': { val: 8, kind: 'unit' },
    'تمن': { val: 8, kind: 'unit' },
    'ثمان': { val: 8, kind: 'unit' },
    'تسعه': { val: 9, kind: 'unit' },
    'تسع': { val: 9, kind: 'unit' },
    // Teens 10..19
    'عشره': { val: 10, kind: 'teen' },
    'عشر': { val: 10, kind: 'teen' },
    'حداشر': { val: 11, kind: 'teen' },
    'احدعشر': { val: 11, kind: 'teen' },
    'اتناشر': { val: 12, kind: 'teen' },
    'تلتاشر': { val: 13, kind: 'teen' },
    'تلاتاشر': { val: 13, kind: 'teen' },
    'اربعتاشر': { val: 14, kind: 'teen' },
    'خمستاشر': { val: 15, kind: 'teen' },
    'ستاشر': { val: 16, kind: 'teen' },
    'سبعتاشر': { val: 17, kind: 'teen' },
    'تمنتاشر': { val: 18, kind: 'teen' },
    'تمانتاشر': { val: 18, kind: 'teen' },
    'تسعتاشر': { val: 19, kind: 'teen' },
    // Tens 20..90
    'عشرين': { val: 20, kind: 'ten' },
    'عشرون': { val: 20, kind: 'ten' },
    'تلاتين': { val: 30, kind: 'ten' },
    'ثلاثين': { val: 30, kind: 'ten' },
    'تلاتون': { val: 30, kind: 'ten' },
    'ثلاثون': { val: 30, kind: 'ten' },
    'اربعين': { val: 40, kind: 'ten' },
    'اربعون': { val: 40, kind: 'ten' },
    'خمسين': { val: 50, kind: 'ten' },
    'خمسون': { val: 50, kind: 'ten' },
    'ستين': { val: 60, kind: 'ten' },
    'ستون': { val: 60, kind: 'ten' },
    'سبعين': { val: 70, kind: 'ten' },
    'سبعون': { val: 70, kind: 'ten' },
    'تمانين': { val: 80, kind: 'ten' },
    'ثمانين': { val: 80, kind: 'ten' },
    'تمانون': { val: 80, kind: 'ten' },
    'ثمانون': { val: 80, kind: 'ten' },
    'تسعين': { val: 90, kind: 'ten' },
    'تسعون': { val: 90, kind: 'ten' },
    // Hundreds 100..900
    'ميه': { val: 100, kind: 'hundred', scale: 100 },
    'مايه': { val: 100, kind: 'hundred', scale: 100 },
    'مائه': { val: 100, kind: 'hundred', scale: 100 },
    'ميتين': { val: 200, kind: 'hundred', scale: 100 },
    'مايتين': { val: 200, kind: 'hundred', scale: 100 },
    'ماتين': { val: 200, kind: 'hundred', scale: 100 },
    'مئتين': { val: 200, kind: 'hundred', scale: 100 },
    'مائتين': { val: 200, kind: 'hundred', scale: 100 },
    'تلتميه': { val: 300, kind: 'hundred', scale: 100 },
    'تلاتميه': { val: 300, kind: 'hundred', scale: 100 },
    'ثلاثميه': { val: 300, kind: 'hundred', scale: 100 },
    'ثلاثمائه': { val: 300, kind: 'hundred', scale: 100 },
    'ربعميه': { val: 400, kind: 'hundred', scale: 100 },
    'اربعميه': { val: 400, kind: 'hundred', scale: 100 },
    'اربعمائه': { val: 400, kind: 'hundred', scale: 100 },
    'خمسميه': { val: 500, kind: 'hundred', scale: 100 },
    'خمسمائه': { val: 500, kind: 'hundred', scale: 100 },
    'ستميه': { val: 600, kind: 'hundred', scale: 100 },
    'ستمائه': { val: 600, kind: 'hundred', scale: 100 },
    'سبعميه': { val: 700, kind: 'hundred', scale: 100 },
    'سبعمائه': { val: 700, kind: 'hundred', scale: 100 },
    'تمنميه': { val: 800, kind: 'hundred', scale: 100 },
    'تمانميه': { val: 800, kind: 'hundred', scale: 100 },
    'ثمانميه': { val: 800, kind: 'hundred', scale: 100 },
    'ثمانمائه': { val: 800, kind: 'hundred', scale: 100 },
    'تسعميه': { val: 900, kind: 'hundred', scale: 100 },
    'تسعمائه': { val: 900, kind: 'hundred', scale: 100 },
    // Thousands & Millions
    'الف': { val: 1000, kind: 'thousand', scale: 1000 },
    'الفين': { val: 2000, kind: 'thousand', scale: 1000 },
    'الفان': { val: 2000, kind: 'thousand', scale: 1000 },
    'الاف': { val: 1000, kind: 'mult_thousand', scale: 1000 },
    'تلاف': { val: 1000, kind: 'mult_thousand', scale: 1000 },
    'مليون': { val: 1000000, kind: 'million', scale: 1000000 },
    // Fractions
    'نص': { val: 0.5, kind: 'fraction' },
    'نصف': { val: 0.5, kind: 'fraction' },
    'ربع': { val: 0.25, kind: 'fraction' }
  };

  var CURRENCY_WORDS = {
    'جنيه': true,
    'جنيهات': true,
    'جنيها': true,
    'ج.م': true,
    'جم': true,
    'ج': true,
    'egp': true,
    'le': true
  };

  var FILLER_VERBS = {
    'دفعت': true,
    'صرفت': true,
    'اشتريت': true,
    'جبت': true,
    'حطيت': true,
    'خدت': true
  };

  var PURCHASE_VERBS = {
    'اشتريت': true,
    'جبت': true
  };

  var INCOME_VERBS = {
    'قبضت': true,
    'استلمت': true,
    'اتحوللي': true,
    'اتحولي': true,
    'بيعت': true,
    'بعت': true
  };

  var SELL_VERBS = {
    'بيعت': true,
    'بعت': true
  };

  var INCOME_KEYWORD_PHRASES = [
    { phrase: 'شغل حر', category: 'شغل حر' }
  ];

  // Note: generic "فلوس" is intentionally excluded so expense phrases like "فلوس الكهربا 300" stay expenses
  var INCOME_KEYWORDS = {
    'مرتب': 'مرتب',
    'راتب': 'مرتب',
    'فريلانس': 'شغل حر',
    'هديه': 'هدية',
    'دخل': 'أخرى',
    'وارد': 'أخرى',
    'مكافاه': 'أخرى',
    'بونص': 'أخرى',
    'عايد': 'أخرى',
    'ارباح': 'أخرى'
  };

  var WEEKDAY_LOOKUP = {
    'الاحد': 0, 'احد': 0, 'حد': 0, 'الحد': 0,
    'الاثنين': 1, 'اثنين': 1, 'اتنين': 1, 'الاتنين': 1,
    'الثلاثاء': 2, 'ثلاثاء': 2, 'تلات': 2, 'التلات': 2, 'تلاتاء': 2,
    'الاربعاء': 3, 'اربعاء': 3, 'اربع': 3, 'الاربع': 3,
    'الخميس': 4, 'خميس': 4,
    'الجمعه': 5, 'جمعه': 5,
    'السبت': 6, 'سبت': 6
  };

  // Ambiguous numeric-overlap weekday words only accepted when explicitly preceded by "يوم" or after "كل اسبوع"
  var AMBIGUOUS_WEEKDAY_WORDS = {
    'اتنين': true,
    'اثنين': true,
    'تلات': true,
    'اربع': true
  };

  var STOP_WORDS = {
    'في': true, 'من': true, 'الي': true, 'علي': true, 'عن': true, 'مع': true,
    'عند': true, 'ب': true, 'و': true, 'او': true, 'ده': true, 'دي': true,
    'اللي': true, 'كان': true, 'تم': true, 'دفع': true, 'دفعت': true,
    'صرفت': true, 'حطيت': true, 'خدت': true,
    'جبت': true, 'اشتريت': true, 'مصروف': true, 'مصاريف': true, 'حاجه': true,
    'شويه': true, 'كيلو': true, 'علبه': true, 'كوبايه': true
  };

  /* ---------- Category Keyword Rules ---------- */
  var CATEGORY_KEYWORDS = [
    {
      category: 'مواصلات',
      phrases: ['سواق اوبر', 'كارت مترو', 'تذكره مترو', 'اشتراك مترو', 'تصليح عربيه', 'صيانه عربيه', 'غسيل عربيه', 'زيت عربيه', 'زيت موتور', 'غيار زيت', 'تغيير زيت'],
      words: [
        'اوبر', 'كريم', 'ديدي', 'اندرايف', 'تاكسي', 'ميكروباص', 'مترو',
        'اتوبيس', 'مواصلات', 'بنزين', 'سولار', 'تفويله', 'تفويل', 'جراج',
        'ركنه', 'كارته', 'قطار', 'قطر', 'توصيله', 'مشوار', 'موقف', 'توكتوك', 'توك توك'
      ]
    },
    {
      category: 'أكل',
      phrases: ['سوبر ماركت', 'هايبر ماركت', 'اكل بيت', 'دليفري اكل', 'شاي بلبن', 'فول وطعميه', 'ايس كريم', 'زيت اكل', 'زيت طعام', 'ازازه ميه', 'ميه معدنيه', 'مياه معدنيه'],
      words: [
        'غدا', 'غداء', 'فطار', 'افطار', 'عشا', 'عشاء', 'اكل', 'قهوه',
        'شاي', 'عصير', 'مطعم', 'سوبرماركت', 'هايبر', 'خضار', 'ميه', 'زيت',
        'فاكهه', 'لحمه', 'فراخ', 'سمك', 'عيش', 'فرن', 'مخبز', 'حلويات',
        'دليفري', 'طلبات', 'بيتزا', 'كشري', 'فول', 'طعميه', 'شاورما',
        'برجر', 'ساندوتش', 'سناكس', 'بقاله', 'نسكافيه', 'كابتشينو', 'لاتيه',
        'جبنه', 'لبن', 'بيض', 'رز', 'مكرونه', 'سكر'
      ]
    },
    {
      category: 'فواتير',
      phrases: ['فاتوره كهرباء', 'فاتوره كهربا', 'فاتوره مياه', 'فاتوره ميه', 'فاتوره غاز', 'فاتوره نت', 'اشتراك نت', 'نت منزلي', 'واي فاي', 'شحن رصيد', 'شحن كارت', 'كارت كهرباء', 'كارت كهربا', 'صيانه عماره'],
      words: [
        'كهرباء', 'كهربا', 'نت', 'انترنت', 'ايجار', 'اجار', 'غاز', 'مياه',
        'فاتوره', 'فواتير', 'باقه', 'شحن', 'رصيد', 'بواب', 'قسط', 'اقساط',
        'اشتراك', 'اشتراكات', 'تليفون', 'ارضي', 'نور', 'وي', 'فودافون', 'اورنج', 'اتصالات'
      ]
    },
    {
      category: 'تسوق',
      phrases: ['هدوم شتوي', 'هدوم صيفي', 'ادوات منزليه', 'اون لاين'],
      words: [
        'هدوم', 'ملابس', 'لبس', 'شاحن', 'موبايل', 'كابل', 'سماعه', 'شنطه',
        'جزمه', 'كوتشي', 'كتاب', 'كتب', 'اكسسوار', 'اكسسوارات', 'شوبينج', 'تسوق',
        'امازون', 'نون', 'مول', 'هديه', 'هدايا', 'برفان', 'عطر', 'ساعه',
        'بنطلون', 'تيشيرت', 'قميص', 'جاكيت', 'فستان', 'طرحه', 'حذاء'
      ]
    },
    {
      category: 'صحة',
      phrases: ['كشف دكتور', 'دكتور اسنان', 'دكتور سنان', 'نظاره طبيه', 'تحاليل طبيه', 'اشتراك جيم'],
      words: [
        'دكتور', 'طبيب', 'صيدليه', 'دوا', 'دواء', 'علاج', 'تحليل', 'تحاليل',
        'اشعه', 'مستشفي', 'عياده', 'كشف', 'اسنان', 'سنان', 'فيتامين', 'فيتامينات',
        'صحه', 'روشته', 'مضاد', 'مسكن', 'جيم'
      ]
    },
    {
      category: 'ترفيه',
      phrases: ['خروجه صحاب', 'بلاي ستيشن', 'تذاكر سينما', 'اشتراك نتفليكس', 'اشتراك نتفلكس'],
      words: [
        'سينما', 'فيلم', 'خروجه', 'فسحه', 'نادي', 'بلايستيشن',
        'لعبه', 'العاب', 'سفر', 'مصيف', 'رحله', 'حفله', 'نتفلكس', 'نتفليكس',
        'سبوتيفاي', 'شاهد', 'ترفيه', 'تذكره', 'تذاكر', 'ملاهي', 'كافيه', 'شيشه'
      ]
    }
  ];

  /* ---------- Tokenize Raw Line ---------- */
  function tokenize(input) {
    var trimmed = String(input || '').trim();
    if (!trimmed) return [];
    var rawParts = trimmed.split(/\s+/);
    var tokens = [];
    for (var i = 0; i < rawParts.length; i++) {
      var raw = rawParts[i];
      var norm = stripOuterPunct(normalizeArabic(raw));
      tokens.push({
        index: i,
        raw: raw,
        norm: norm,
        stem: stemWord(norm)
      });
    }
    return tokens;
  }

  /* ---------- Parse a Single Numeric or Spoken Word ---------- */
  function classifyNumberToken(norm) {
    if (!norm) return null;

    var hasWaw = false;
    var hasBa = false;
    var core = norm;

    // Handle attached leading "و" (and) — e.g. "وخمسين", "ومية", "ونص", "و150"
    if (core.length > 1 && core.charAt(0) === 'و' && !SPOKEN_VALUES[core]) {
      var afterWaw = core.slice(1);
      if (SPOKEN_VALUES[afterWaw] || /^ب?\d+(?:,\d{3})*(?:\.\d+)?(?:ج\.م|جنيهات|جنيه|جم|ج|egp)?$/.test(afterWaw)) {
        hasWaw = true;
        core = afterWaw;
      }
    }

    // Handle attached leading "ب" (for/at) — e.g. "ب150", "بخمسين", "بمية"
    if (core.length > 1 && core.charAt(0) === 'ب' && !SPOKEN_VALUES[core]) {
      var afterBa = core.slice(1);
      if (SPOKEN_VALUES[afterBa] || /^\d+(?:,\d{3})*(?:\.\d+)?(?:ج\.م|جنيهات|جنيه|جم|ج|egp)?$/.test(afterBa)) {
        hasBa = true;
        core = afterBa;
      }
    }

    // Check ASCII digits (optionally with attached currency suffix like 150ج or 150جنيه)
    var numMatch = core.match(/^(\d+(?:,\d{3})*(?:\.\d+)?)(ج\.م|جنيهات|جنيه|جم|ج|egp)?$/);
    if (numMatch) {
      var parsedNum = parseFloat(numMatch[1].replace(/,/g, ''));
      if (isFinite(parsedNum) && parsedNum > 0) {
        return {
          kind: 'digits',
          val: parsedNum,
          scale: parsedNum >= 1000 ? 1000 : (parsedNum >= 100 ? 100 : 1),
          hasWaw: hasWaw,
          hasBa: hasBa,
          hasCurrencySuffix: Boolean(numMatch[2])
        };
      }
    }

    // Check spoken lexicon
    var lex = SPOKEN_VALUES[core];
    if (lex) {
      return {
        kind: lex.kind,
        val: lex.val,
        scale: lex.scale || 1,
        hasWaw: hasWaw,
        hasBa: hasBa,
        hasCurrencySuffix: false
      };
    }

    return null;
  }

  /* ---------- Water-Context Guard ("مية" = water vs 100) ---------- */
  var WATER_BEFORE_WORDS = {
    'فاتوره': true, 'ازازه': true, 'زجاجه': true, 'قاروره': true,
    'كوبايه': true, 'فلتر': true, 'جالون': true, 'كارتونه': true,
    'صندوق': true, 'شرب': true, 'ماتور': true, 'عداد': true
  };
  var WATER_AFTER_WORDS = {
    'معدنيه': true, 'ساقعه': true, 'غازيه': true, 'فواره': true, 'شرب': true
  };

  function isWaterWordToken(tokens, idx) {
    var norm = tokens[idx] ? tokens[idx].norm : '';
    if (norm !== 'ميه') return false;
    var prev = idx > 0 ? tokens[idx - 1] : null;
    var next = idx + 1 < tokens.length ? tokens[idx + 1] : null;
    if (prev && (WATER_BEFORE_WORDS[prev.norm] || WATER_BEFORE_WORDS[prev.stem])) return true;
    if (next && (WATER_AFTER_WORDS[next.norm] || WATER_AFTER_WORDS[next.stem])) return true;
    return false;
  }

  /* ---------- Parse Contiguous Spoken / Numeric Phrase Starting at startIdx ---------- */
  function parseNumberPhraseAt(tokens, startIdx, consumed) {
    var i = startIdx;
    if (consumed[i]) return null;
    if (isWaterWordToken(tokens, i)) return null;

    var first = classifyNumberToken(tokens[i].norm);
    if (!first) return null;
    // Do not start a number phrase with a bare multiplier ("تلاف" / "الاف") or "تلت" unless followed by thousand
    if (first.kind === 'mult_thousand') return null;

    var total = 0;
    var current = 0;
    var lastScale = 1;
    var hasDigits = false;
    var hasAnyValue = false;
    var hasPriceMarker = Boolean(first.hasBa || first.hasCurrencySuffix || (startIdx > 0 && !consumed[startIdx - 1] && tokens[startIdx - 1].norm === 'ب'));
    var lastConsumed = -1;
    var phraseWords = 0;
    var startedWithFraction = false;

    while (i < tokens.length && !consumed[i]) {
      var tkNorm = tokens[i].norm;

      // Standalone "و" connector between number words
      if (tkNorm === 'و') {
        if (!hasAnyValue) break;
        if (i + 1 < tokens.length && !consumed[i + 1] && !isWaterWordToken(tokens, i + 1) && classifyNumberToken(tokens[i + 1].norm)) {
          i++;
          continue;
        }
        break;
      }

      if (isWaterWordToken(tokens, i)) break;

      var info = classifyNumberToken(tkNorm);
      if (!info) break;

      // Never fuse an explicit price preposition ("بخمسة", "ب150") onto a preceding word like "مية"
      if (hasAnyValue && info.hasBa) {
        break;
      }

      // Reject second unrelated number unless connected properly (e.g., avoid fusing "150 200" unless spoken/unit)
      if (hasAnyValue && info.kind === 'digits' && !info.hasWaw && tokens[i - 1].norm !== 'و') {
        break;
      }
      // If we already have a standalone non-connector spoken number and next is another unrelated unit without "و"
      if (hasAnyValue && !info.hasWaw && tokens[i - 1].norm !== 'و') {
        var allowDirect =
          (info.kind === 'thousand' || info.kind === 'mult_thousand' || info.kind === 'million' || info.kind === 'hundred') ||
          (startedWithFraction && (info.kind === 'thousand' || info.kind === 'hundred' || info.kind === 'million')) ||
          (lastScale >= 100 && (info.kind === 'unit' || info.kind === 'teen' || info.kind === 'ten' || info.kind === 'hundred'));
        if (!allowDirect) break;
      }

      if (info.hasCurrencySuffix) {
        hasPriceMarker = true;
      }

      if (info.kind === 'digits') {
        hasDigits = true;
        current += info.val;
        lastScale = info.scale;
        hasAnyValue = true;
        lastConsumed = i;
        phraseWords++;
        if (info.hasCurrencySuffix) {
          i++;
          break;
        }
      } else if (info.kind === 'fraction') {
        // Case 1: Leading fraction ("نص ألف" = 500, "نص مية" = 50, "ربع ألف" = 250)
        if (!hasAnyValue) {
          var nextInfo = (i + 1 < tokens.length && !consumed[i + 1]) ? classifyNumberToken(tokens[i + 1].norm) : null;
          if (nextInfo && (nextInfo.kind === 'thousand' || nextInfo.kind === 'hundred' || nextInfo.kind === 'million') && nextInfo.val >= 100) {
            total += info.val * nextInfo.val;
            lastScale = nextInfo.scale || nextInfo.val;
            hasAnyValue = true;
            startedWithFraction = true;
            lastConsumed = i + 1;
            phraseWords += 2;
            i += 2;
            continue;
          }
          // Standalone "نص" NOT followed by a numeric unit (e.g., "نص كيلو لحمة 200") -> NOT an amount!
          return null;
        } else {
          // Case 2: Trailing fraction ("ألف ونص" = 1500, "مية ونص" = 150, "ألفين ونص" = 2500, "5 ونص" = 5.5)
          var nextAfterFrac = (i + 1 < tokens.length && !consumed[i + 1]) ? classifyNumberToken(tokens[i + 1].norm) : null;
          if (nextAfterFrac && (nextAfterFrac.kind === 'thousand' || nextAfterFrac.kind === 'hundred' || nextAfterFrac.kind === 'million')) {
            total += current + (info.val * nextAfterFrac.val);
            current = 0;
            lastScale = nextAfterFrac.scale || nextAfterFrac.val;
            lastConsumed = i + 1;
            phraseWords += 2;
            i += 2;
            continue;
          }
          var unitScale = lastScale >= 100 ? lastScale : 1;
          current += info.val * unitScale;
          lastConsumed = i;
          phraseWords++;
        }
      } else if (info.kind === 'unit_mult') {
        // "تلت" only counts if immediately followed by "تلاف" / "الاف" / "الف"
        var peek = (i + 1 < tokens.length && !consumed[i + 1]) ? classifyNumberToken(tokens[i + 1].norm) : null;
        if (peek && (peek.kind === 'mult_thousand' || peek.kind === 'thousand')) {
          total += info.val * 1000;
          lastScale = 1000;
          hasAnyValue = true;
          lastConsumed = i + 1;
          phraseWords += 2;
          i += 2;
          continue;
        }
        break;
      } else if (info.kind === 'mult_thousand') {
        if (current > 0) {
          total += current * 1000;
          current = 0;
          lastScale = 1000;
          lastConsumed = i;
          phraseWords++;
        } else {
          break;
        }
      } else if (info.kind === 'thousand' || info.kind === 'million') {
        if (current > 0 && current < 1000 && info.val === 1000 && !info.hasWaw && (i === 0 || tokens[i - 1].norm !== 'و')) {
          total += current * info.val;
          current = 0;
        } else if (current > 0 && current < 1000 && info.val === 1000000 && !info.hasWaw && (i === 0 || tokens[i - 1].norm !== 'و')) {
          total += current * info.val;
          current = 0;
        } else {
          total += current + info.val;
          current = 0;
        }
        lastScale = info.scale;
        hasAnyValue = true;
        lastConsumed = i;
        phraseWords++;
      } else if (info.kind === 'hundred') {
        if (current > 0 && current <= 9 && info.val === 100 && !info.hasWaw && (i === 0 || tokens[i - 1].norm !== 'و')) {
          current = current * 100;
        } else {
          current += info.val;
        }
        lastScale = 100;
        hasAnyValue = true;
        lastConsumed = i;
        phraseWords++;
      } else {
        // unit (1..9), teen (10..19), ten (20..90)
        current += info.val;
        lastScale = 1;
        hasAnyValue = true;
        lastConsumed = i;
        phraseWords++;
      }

      i++;
    }

    var finalVal = Math.round((total + current) * 100) / 100;
    if (!hasAnyValue || !isFinite(finalVal) || finalVal <= 0 || lastConsumed < startIdx) {
      return null;
    }

    if (lastConsumed + 1 < tokens.length && !consumed[lastConsumed + 1] && CURRENCY_WORDS[tokens[lastConsumed + 1].norm]) {
      hasPriceMarker = true;
    }

    return {
      value: finalVal,
      start: startIdx,
      end: lastConsumed,
      hasDigits: hasDigits,
      hasPriceMarker: hasPriceMarker,
      words: phraseWords
    };
  }

  function extractAmount(tokens, consumed) {
    var candidates = [];
    var idx = 0;
    while (idx < tokens.length) {
      if (consumed[idx]) {
        idx++;
        continue;
      }
      var cand = parseNumberPhraseAt(tokens, idx, consumed);
      if (cand) {
        candidates.push(cand);
        idx = cand.end + 1;
      } else {
        idx++;
      }
    }

    if (candidates.length === 0) return null;

    // Prefer digit candidates first, then explicit price markers ("بـ" / currency), then multi-word phrases
    var best = candidates[0];
    for (var c = 1; c < candidates.length; c++) {
      var cur = candidates[c];
      if (cur.hasDigits && !best.hasDigits) {
        best = cur;
      } else if (cur.hasDigits === best.hasDigits) {
        if (cur.hasPriceMarker && !best.hasPriceMarker) {
          best = cur;
        } else if (cur.hasPriceMarker === best.hasPriceMarker) {
          if (cur.words > best.words) {
            best = cur;
          } else if (cur.words === best.words && best.value <= 2 && cur.value > 2) {
            // Avoid picking "واحد" (e.g. "واحد شاي خمسين") over actual price "خمسين"
            best = cur;
          }
        }
      }
    }

    // Mark matched phrase tokens as consumed
    for (var k = best.start; k <= best.end; k++) {
      consumed[k] = true;
    }

    // Consume optional preceding standalone "ب" or "بـ"
    if (best.start > 0 && !consumed[best.start - 1] && tokens[best.start - 1].norm === 'ب') {
      consumed[best.start - 1] = true;
    }

    // Consume optional trailing currency word (جنيه / ج.م / جم / EGP)
    if (best.end + 1 < tokens.length && !consumed[best.end + 1] && CURRENCY_WORDS[tokens[best.end + 1].norm]) {
      consumed[best.end + 1] = true;
    }

    return best.value;
  }

  /* ---------- Date & Recurring Extractors ---------- */
  function extractDate(tokens, consumed, todayISO) {
    for (var i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      var w = tokens[i].norm;
      var nextW = (i + 1 < tokens.length && !consumed[i + 1]) ? tokens[i + 1].norm : '';

      if (w === 'اول' && (nextW === 'امبارح' || nextW === 'البارح' || nextW === 'امس')) {
        consumed[i] = true;
        consumed[i + 1] = true;
        return shiftDaysISO(todayISO, -2);
      }
      if (w === 'امبارح' || w === 'امس' || w === 'البارح' || w === 'البارحه') {
        consumed[i] = true;
        return shiftDaysISO(todayISO, -1);
      }
      if (w === 'النهارده' || w === 'اليوم') {
        consumed[i] = true;
        return todayISO;
      }
    }
    return todayISO;
  }

  function extractSchedule(tokens, consumed) {
    var frequency = null;
    var explicitWeekday = null;

    for (var i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      var w = tokens[i].norm;
      var nextW = (i + 1 < tokens.length && !consumed[i + 1]) ? tokens[i + 1].norm : '';
      var thirdW = (i + 2 < tokens.length && !consumed[i + 2]) ? tokens[i + 2].norm : '';

      // Weekly: "كل اسبوع", "اسبوعيا", "اسبوعي", "بشكل اسبوعي"
      if (w === 'كل' && nextW === 'اسبوع') {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'weekly';
        break;
      }
      if (w === 'بشكل' && (nextW === 'اسبوعي' || nextW === 'اسبوعيا')) {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'weekly';
        break;
      }
      if (w === 'اسبوعي' || w === 'اسبوعيا') {
        consumed[i] = true;
        frequency = 'weekly';
        break;
      }

      // Weekly shorthand: "كل يوم <weekday>" or "كل <unambiguous weekday>"
      if (w === 'كل' && nextW === 'يوم' && WEEKDAY_LOOKUP.hasOwnProperty(thirdW)) {
        consumed[i] = true;
        consumed[i + 1] = true;
        consumed[i + 2] = true;
        frequency = 'weekly';
        explicitWeekday = WEEKDAY_LOOKUP[thirdW];
        break;
      }
      if (w === 'كل' && WEEKDAY_LOOKUP.hasOwnProperty(nextW) && !AMBIGUOUS_WEEKDAY_WORDS[nextW]) {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'weekly';
        explicitWeekday = WEEKDAY_LOOKUP[nextW];
        break;
      }

      // Yearly: "كل سنه", "سنويا", "سنوي", "بشكل سنوي"
      if (w === 'كل' && nextW === 'سنه') {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'yearly';
        break;
      }
      if (w === 'بشكل' && (nextW === 'سنوي' || nextW === 'سنويا')) {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'yearly';
        break;
      }
      if (w === 'سنوي' || w === 'سنويا') {
        consumed[i] = true;
        frequency = 'yearly';
        break;
      }

      // Monthly: "كل شهر", "شهريا", "شهري", "بشكل شهري"
      if (w === 'كل' && nextW === 'شهر') {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'monthly';
        break;
      }
      if (w === 'بشكل' && (nextW === 'شهري' || nextW === 'شهريا')) {
        consumed[i] = true;
        consumed[i + 1] = true;
        frequency = 'monthly';
        break;
      }
      if (w === 'شهري' || w === 'شهريا') {
        consumed[i] = true;
        frequency = 'monthly';
        break;
      }
    }

    // If weekly schedule was detected without inline weekday, look for an explicit weekday token
    if (frequency === 'weekly' && explicitWeekday === null) {
      for (var d = 0; d < tokens.length; d++) {
        if (consumed[d]) continue;
        var dw = tokens[d].norm;
        var dNext = (d + 1 < tokens.length && !consumed[d + 1]) ? tokens[d + 1].norm : '';
        if (dw === 'يوم' && WEEKDAY_LOOKUP.hasOwnProperty(dNext)) {
          consumed[d] = true;
          consumed[d + 1] = true;
          explicitWeekday = WEEKDAY_LOOKUP[dNext];
          break;
        }
        if (WEEKDAY_LOOKUP.hasOwnProperty(dw) && !AMBIGUOUS_WEEKDAY_WORDS[dw]) {
          consumed[d] = true;
          explicitWeekday = WEEKDAY_LOOKUP[dw];
          break;
        }
      }
    }

    return {
      isRecurring: Boolean(frequency),
      frequency: frequency,
      weekday: explicitWeekday
    };
  }

  var SELL_L_OBJECTS = {
    'لاب': true, 'لابتوب': true, 'لعبه': true, 'لمبه': true, 'لوحه': true, 'لحمه': true, 'لبس': true
  };

  /* ---------- Filler & Income Verbs Removal ---------- */
  function extractVerbs(tokens, consumed) {
    var hasExpenseVerb = false;
    var hasPurchaseVerb = false;
    var hasIncomeVerb = false;
    var hasSellVerb = false;

    for (var i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      var w = tokens[i].norm;
      if (w === 'بعت') {
        var nextTk = (i + 1 < tokens.length && !consumed[i + 1]) ? tokens[i + 1].norm : '';
        var isTransferSend =
          nextTk === 'فلوس' || nextTk === 'تحويل' || nextTk === 'انستاباي' ||
          nextTk === 'ل' || nextTk === 'الي' || nextTk === 'علي' ||
          (nextTk.length >= 3 && nextTk.charAt(0) === 'ل' && !SELL_L_OBJECTS[nextTk]);
        if (isTransferSend) {
          hasExpenseVerb = true;
          continue;
        }
      }
      if (INCOME_VERBS[w]) {
        hasIncomeVerb = true;
        if (SELL_VERBS[w]) hasSellVerb = true;
        consumed[i] = true;
      } else if (FILLER_VERBS[w]) {
        hasExpenseVerb = true;
        if (PURCHASE_VERBS[w]) hasPurchaseVerb = true;
        consumed[i] = true;
      }
    }
    return {
      hasExpenseVerb: hasExpenseVerb,
      hasPurchaseVerb: hasPurchaseVerb,
      hasIncomeVerb: hasIncomeVerb,
      hasSellVerb: hasSellVerb
    };
  }

  /* ---------- Build Clean Note from Remaining Tokens ---------- */
  function extractNote(tokens, consumed) {
    var kept = [];
    for (var i = 0; i < tokens.length; i++) {
      if (consumed[i]) continue;
      kept.push(tokens[i]);
    }
    // Trim dangling connectors ("و", "ب") at start or end of note
    while (kept.length > 0 && (kept[0].norm === 'و' || kept[0].norm === 'ب')) {
      kept.shift();
    }
    while (kept.length > 0 && (kept[kept.length - 1].norm === 'و' || kept[kept.length - 1].norm === 'ب')) {
      kept.pop();
    }

    var words = [];
    for (var j = 0; j < kept.length; j++) {
      words.push(kept[j].raw);
    }
    return words.join(' ').trim().slice(0, 120);
  }

  /* ---------- Category Detection (Custom -> Keywords -> History -> Purchase Verb -> أخرى) ---------- */
  function extractMeaningfulStems(text) {
    var tks = tokenize(text);
    var stems = [];
    var seen = {};
    for (var i = 0; i < tks.length; i++) {
      var st = tks[i].stem;
      if (!st || st.length < 2 || STOP_WORDS[st] || /^\d+$/.test(st)) continue;
      if (!seen[st]) {
        seen[st] = true;
        stems.push(st);
      }
    }
    return stems;
  }

  function matchIncomeKeyword(noteText) {
    var normNote = normalizeArabic(noteText || '');
    var paddedNote = ' ' + normNote.replace(/\s+/g, ' ').trim() + ' ';
    for (var p = 0; p < INCOME_KEYWORD_PHRASES.length; p++) {
      if (paddedNote.indexOf(' ' + INCOME_KEYWORD_PHRASES[p].phrase + ' ') !== -1) {
        return { matched: true, category: INCOME_KEYWORD_PHRASES[p].category };
      }
    }
    var tks = tokenize(noteText || '');
    for (var t = 0; t < tks.length; t++) {
      var n = tks[t].norm;
      var st = tks[t].stem;
      var matchedCat = INCOME_KEYWORDS[n] || INCOME_KEYWORDS[st] || null;
      if (!matchedCat) continue;

      // "هدية لأمي" / "هدية لصاحبي" / "هدية عيد ميلاد" is an outgoing gift (expense), not income
      if (n === 'هديه' || st === 'هديه') {
        var nextW = (t + 1 < tks.length) ? tks[t + 1].norm : '';
        if (
          nextW === 'ل' || nextW === 'الي' || nextW === 'عشان' || nextW === 'عيد' ||
          (nextW.length >= 3 && nextW.charAt(0) === 'ل')
        ) {
          continue;
        }
      }
      return { matched: true, category: matchedCat };
    }
    return { matched: false, category: null };
  }

  function detectIncomeCategory(noteText, history, hasSellVerb, incomeKw) {
    if (incomeKw && incomeKw.matched) {
      return { category: incomeKw.category, source: 'keyword' };
    }
    if (hasSellVerb) {
      return { category: 'بيع حاجة', source: 'verb' };
    }
    if (Array.isArray(history) && history.length > 0) {
      var noteStems = extractMeaningfulStems(noteText);
      if (noteStems.length > 0) {
        var stemSet = {};
        for (var s = 0; s < noteStems.length; s++) stemSet[noteStems[s]] = true;
        var sortedHistory = history.slice().sort(function (a, b) {
          var da = String(a.date || '');
          var db = String(b.date || '');
          if (db !== da) return db.localeCompare(da);
          return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        });
        for (var h = 0; h < sortedHistory.length; h++) {
          var past = sortedHistory[h];
          if (!past || past.type !== 'income' || !past.note || !App.isValidIncomeCategory(past.category)) continue;
          var pastStems = extractMeaningfulStems(past.note);
          for (var ps = 0; ps < pastStems.length; ps++) {
            if (stemSet[pastStems[ps]]) {
              return { category: past.category, source: 'history' };
            }
          }
        }
      }
    }
    return { category: 'أخرى', source: 'default' };
  }

  function detectCategory(noteText, history, hasPurchaseVerb) {
    var normNote = normalizeArabic(noteText || '');
    var tks = tokenize(noteText || '');
    var paddedNote = ' ' + normNote.replace(/\s+/g, ' ').trim() + ' ';

    // 0. Check user custom category names first (exact phrase or stemmed word match)
    if (typeof App.getAllExpenseCategories === 'function') {
      var allCats = App.getAllExpenseCategories();
      for (var cc = 0; cc < allCats.length; cc++) {
        var cObj = allCats[cc];
        if (!cObj || !cObj.id || (App.CATEGORY_MAP && App.CATEGORY_MAP[cObj.id])) continue;
        var normLabel = stripOuterPunct(normalizeArabic(cObj.label || cObj.id)).replace(/\s+/g, ' ').trim();
        if (!normLabel) continue;
        if (paddedNote.indexOf(' ' + normLabel + ' ') !== -1) {
          return { category: cObj.id, source: 'custom' };
        }
        var labelStem = stemWord(normLabel);
        for (var ct = 0; ct < tks.length; ct++) {
          if (tks[ct].norm === normLabel || (labelStem && (tks[ct].stem === labelStem || tks[ct].norm === labelStem))) {
            return { category: cObj.id, source: 'custom' };
          }
        }
      }
    }

    // 1. Check multi-word phrases first on whole-word boundaries (prevents "اشتراك نت" matching "اشتراك نتفليكس")
    for (var r = 0; r < CATEGORY_KEYWORDS.length; r++) {
      var rule = CATEGORY_KEYWORDS[r];
      for (var p = 0; p < rule.phrases.length; p++) {
        if (paddedNote.indexOf(' ' + rule.phrases[p] + ' ') !== -1) {
          return { category: rule.category, source: 'keyword' };
        }
      }
    }

    // 2. Check single-word keywords (exact norm or stem without "ال")
    for (var r2 = 0; r2 < CATEGORY_KEYWORDS.length; r2++) {
      var rule2 = CATEGORY_KEYWORDS[r2];
      for (var t = 0; t < tks.length; t++) {
        var n = tks[t].norm;
        var st = tks[t].stem;
        for (var w = 0; w < rule2.words.length; w++) {
          var kw = rule2.words[w];
          if (n === kw || st === kw) {
            return { category: rule2.category, source: 'keyword' };
          }
        }
      }
    }

    // 3. Learn from history: most recent past expense sharing a meaningful word
    if (Array.isArray(history) && history.length > 0) {
      var noteStems = extractMeaningfulStems(noteText);
      if (noteStems.length > 0) {
        var stemSet = {};
        for (var s = 0; s < noteStems.length; s++) stemSet[noteStems[s]] = true;

        var sortedHistory = history.slice().sort(function (a, b) {
          var da = String(a.date || '');
          var db = String(b.date || '');
          if (db !== da) return db.localeCompare(da);
          return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        });

        for (var h = 0; h < sortedHistory.length; h++) {
          var past = sortedHistory[h];
          if (!past || past.type === 'income' || !past.note || !App.isValidCategory(past.category)) continue;
          var pastStems = extractMeaningfulStems(past.note);
          for (var ps = 0; ps < pastStems.length; ps++) {
            if (stemSet[pastStems[ps]]) {
              return { category: past.category, source: 'history' };
            }
          }
        }
      }
    }

    // 4. Purchase verb fallback ("اشتريت" / "جبت") -> تسوق instead of أخرى
    if (hasPurchaseVerb) {
      return { category: 'تسوق', source: 'verb' };
    }

    return { category: 'أخرى', source: 'default' };
  }

  /* ---------- Main Public Pure Entry Point ---------- */
  function parseExpenseLine(rawInput, options) {
    var opts = options || {};
    var todayISO = (opts.todayISO && App.isValidISODate(opts.todayISO))
      ? opts.todayISO
      : App.getLocalTodayISO();
    var history = Array.isArray(opts.history) ? opts.history : [];

    var trimmed = String(rawInput || '').trim();
    if (!trimmed) {
      return {
        ok: false,
        amount: null,
        category: null,
        categorySource: null,
        date: null,
        note: '',
        isRecurring: false,
        type: 'expense',
        frequency: null,
        weekday: null,
        error: 'اكتب المصروف الأول، مثلاً: 150 أوبر أو خمسمية سوبر ماركت'
      };
    }

    var tokens = tokenize(trimmed);
    var consumed = {};

    // Extract recurring schedule, date & amount first so they don't interfere with note
    var schedule = extractSchedule(tokens, consumed);
    var date = extractDate(tokens, consumed, todayISO);
    var amount = extractAmount(tokens, consumed);

    if (!amount || !isFinite(amount) || amount <= 0) {
      return {
        ok: false,
        amount: null,
        category: null,
        categorySource: null,
        date: null,
        note: '',
        isRecurring: false,
        type: 'expense',
        frequency: null,
        weekday: null,
        error: 'مش لاقي مبلغ في الجملة. اكتب رقم أو مبلغ بالكلام زي "150" أو "مية وخمسين".'
      };
    }

    var verbs = extractVerbs(tokens, consumed);
    var note = extractNote(tokens, consumed);
    var incomeKw = matchIncomeKeyword(note);

    // Determine income vs expense:
    // - Explicit income verb always wins (e.g. "بيعت الموبايل 3000" -> income / بيع حاجة)
    // - Income keyword wins unless an explicit expense verb (e.g. "اشتريت هدية 200") is present
    var isIncome = verbs.hasIncomeVerb || (incomeKw.matched && !verbs.hasExpenseVerb);
    var entryType = isIncome ? 'income' : 'expense';

    var catResult = isIncome
      ? detectIncomeCategory(note, history, verbs.hasSellVerb, incomeKw)
      : detectCategory(note, history, verbs.hasPurchaseVerb);

    if (!note) {
      note = catResult.category;
    }

    var finalFrequency = schedule.isRecurring ? schedule.frequency : null;
    var finalWeekday = null;
    if (finalFrequency === 'weekly') {
      finalWeekday = (schedule.weekday !== null) ? schedule.weekday : App.getWeekdayFromISO(date);
    }

    return {
      ok: true,
      amount: amount,
      category: catResult.category,
      categorySource: catResult.source,
      date: date,
      note: note,
      isRecurring: schedule.isRecurring,
      type: entryType,
      frequency: finalFrequency,
      weekday: finalWeekday,
      error: null
    };
  }

  App.Parser = {
    toAsciiDigits: toAsciiDigits,
    normalizeArabic: normalizeArabic,
    parseExpenseLine: parseExpenseLine
  };
})(window);
