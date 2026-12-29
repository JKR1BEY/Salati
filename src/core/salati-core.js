/* صلاتي — النواة المشتركة بين إصدار سطح المكتب والإصدار المحمول.
   ملف UTF-8 مستقل تماماً عن Electron وDOM: يُحمّل في العملية الرئيسية عبر require،
   وفي تطبيق الهاتف عبر Vite. جميع الاعتماديات الخارجية (adhan / tz-lookup) تُحقن
   صراحةً عبر withAdhan() حتى تبقى النواة قابلة للاختبار والاستخدام في المتصفح. */
(function (root, factory) {
  'use strict';
  const api = factory();
  // في المتصفح (ومع Vite الذي يوفّر كائن module وهمي) ننشر الواجهة على window
  // حتى يقرأها العارض المشترك مباشرة. في Node نستخدم CommonJS كما في Electron.
  if (typeof window !== 'undefined' && root === window) root.SalatiCore = api;
  else if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SalatiCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRAYER_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const NEXT_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const PRAYERS = [
    { key: 'fajr', name: 'الفجر' },
    { key: 'sunrise', name: 'الشروق' },
    { key: 'dhuhr', name: 'الظهر' },
    { key: 'asr', name: 'العصر' },
    { key: 'maghrib', name: 'المغرب' },
    { key: 'isha', name: 'العشاء' }
  ];
  const PRAYER_NAMES = Object.fromEntries(PRAYERS.map((item) => [item.key, item.name]));

  const METHOD_LABELS = {
    auto: 'تلقائي حسب البلد',
    Turkey: 'تركيا — ديانت',
    MuslimWorldLeague: 'رابطة العالم الإسلامي',
    Egyptian: 'الهيئة المصرية العامة للمساحة',
    Karachi: 'جامعة العلوم الإسلامية — كراتشي',
    UmmAlQura: 'أم القرى — مكة المكرمة',
    Dubai: 'دبي',
    Kuwait: 'الكويت',
    Qatar: 'قطر',
    Singapore: 'سنغافورة',
    Tehran: 'طهران',
    NorthAmerica: 'أمريكا الشمالية (ISNA)',
    MoonsightingCommittee: 'لجنة رؤية القمر',
    Other: 'حسب زاوية مخصّصة'
  };

  const COUNTRY_METHOD = {
    TR: 'Turkey', SA: 'UmmAlQura', AE: 'Dubai', KW: 'Kuwait', QA: 'Qatar',
    EG: 'Egyptian', PS: 'Egyptian', JO: 'Egyptian', SY: 'Egyptian', LB: 'Egyptian',
    IQ: 'Egyptian', YE: 'UmmAlQura', SD: 'Egyptian', LY: 'Egyptian', TN: 'Egyptian',
    DZ: 'Egyptian', MA: 'Egyptian', MR: 'Egyptian', SO: 'Egyptian', DJ: 'Egyptian',
    PK: 'Karachi', IN: 'Karachi', BD: 'Karachi', AF: 'Karachi', LK: 'Karachi',
    US: 'NorthAmerica', CA: 'NorthAmerica', GB: 'MoonsightingCommittee',
    SG: 'Singapore', IR: 'Tehran'
  };

  const DEFAULT_SETTINGS = {
    location: {
      name: 'أنقرة',
      country: 'تركيا',
      countryCode: 'TR',
      lat: 39.9199,
      lng: 32.8543,
      timezone: 'Europe/Istanbul',
      source: 'default'
    },
    method: 'auto',
    madhab: 'shafi',
    highLatitude: 'middle',
    notifications: true,
    preAdhanMinutes: 5,
    focusEnabled: false,
    focusLeadMinutes: 5,
    focusDurationMinutes: 5,
    focusDismissOnAdhan: true,
    focusCloseNotice: false,
    sound: 'makkah',
    customSoundPath: null,
    volume: 0.85,
    theme: 'dark',
    timeFormat: '12',
    timeFormatDefaultMigrated: false,
    hijriOffset: 0,
    closeToTray: true,
    autoLaunch: false,
    taskbarWidgetEnabled: true,
    popupPosition: 100,
    taskbarPosition: 100,
    trayHintShown: false,
    autoUpdateCheck: true
  };

  const SOUND_FILES = {
    makkah: 'makkah.mp3',
    madinah: 'madinah.mp3',
    abdulbasit: 'abdulbasit.mp3'
  };
  const SOUND_LABELS = {
    makkah: 'أذان مكة',
    madinah: 'أذان المدينة',
    abdulbasit: 'أذان عبد الباسط عبد الصمد',
    none: 'إشعار فقط'
  };
  const VALID_SOUNDS = [...Object.keys(SOUND_FILES), 'custom', 'none'];
  const PRE_ADHAN_OPTIONS = [0, 5, 10, 15, 20];
  const FOCUS_LEAD_OPTIONS = [30, 25, 20, 15, 10, 5, 0, -5, -10, -15, -20, -25, -30];
  const FOCUS_DURATION_OPTIONS = [5, 10, 15, 30];

  const THEME_META = {
    dark: { icon: '#i-moon', label: 'الوضع الداكن' },
    gold: { icon: '#i-sparkle', label: 'الثيم الذهبي' },
    light: { icon: '#i-sun', label: 'الوضع الفاتح' }
  };
  const THEME_OPTIONS = [
    { value: 'dark', label: THEME_META.dark.label, icon: THEME_META.dark.icon },
    { value: 'gold', label: THEME_META.gold.label, icon: THEME_META.gold.icon },
    { value: 'light', label: THEME_META.light.label, icon: THEME_META.light.icon }
  ];

    const SPIRITUAL_PERIODS = {
    fajr: 'الفجر · وقت السَّحَر',
    sunrise: 'الشروق · طُلُوع الشمس',
    dhuhr: 'الظهر · أوّل النهار',
    asr: 'العصر · قبل الغروب',
    maghrib: 'المغرب · بعد غياب الشمس',
    isha: 'العشاء · سواد الليل'
  };

  // مكتبة آيات صحيحة مختارة بسورها وآياتها، بخط عربي مشكّل متوافق مع الواجهة.
  const SPIRITUAL_VERSES = [
    { text: 'قُلْ هُوَ اللَّهُ أَحَدٌ ۝ اللَّهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ', ref: 'سورة الإخلاص ١١٢: ١–٤' },
    { text: 'إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كُتَابًا مَّوْقُوتًا', ref: 'سورة النساء ٤: ١٠٣' },
    { text: 'حَافِظُوا عَلَى الصَّلَوَاتِ وَالصَّلَاةِ الْوُسْطَىٰ وَقُومُوا لِلَّهِ قَانِتِينَ', ref: 'سورة البقرة ٢: ٢٣٨' },
    { text: 'وَالْعَصْرِ ۝ إِنَّ الْإِنسَانَ لَفِي خُسْرٍ ۝ إِلَّا الَّذِينَ آمَنُوا وَعَمِلُوا الصَّالِحَاتِ وَتَوَاصَوْا بِالْحَقِّ وَتَوَاصَوْا بِالصَّبْرِ', ref: 'سورة العصر ١٠٣: ١–٣' },
    { text: 'وَقُل رَّبِّ زِدْنِي عِلْمًا', ref: 'سورة طه ٢٠: ١١٤' },
    { text: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا', ref: 'سورة الشرح ٩٤: ٥–٦' },
    { text: 'فَاذْكُرُونِي أَذْكُرْكُمْ', ref: 'سورة البقرة ٢: ١٥٢' },
    { text: 'وَإِذَا سَأَلَكَ عِبَادِي عَنِّي فَإِنِّي قَرِيبٌ ۖ أُجِيبُ دَعْوَةَ الدَّاعِ إِذَا دَعَانِ', ref: 'سورة البقرة ٢: ١٨٦' },
    { text: 'فَسُبْحَانَ اللَّهِ حِينَ تُمْسُونَ وَحِينَ تُصْبِحُونَ ۝ وَلَهُ الْحَمْدُ فِي السَّمَاوَاتِ وَالْأَرْضِ وَعَشِيًّا وَحِينَ تُظْهِرُونَ', ref: 'سورة الروم ٣٠: ١٧–١٨' },
    { text: 'سُبْحَانَ رَبِّكَ رَبِّ الْعِزَّةِ عَمَّا يَصِفُونَ ۝ وَسَلَامٌ عَلَى الْمُرْسَلِينَ ۝ وَالْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', ref: 'سورة الصافات ٣٧: ١٨٠–١٨٢' },
    { text: 'وَعَلَى اللَّهِ فَتَوَكَّلُوا إِن كُنتُم مُّؤْمِنِينَ', ref: 'سورة المائدة ٥: ٢٣' },
    { text: 'وَمَن يَتَّقِ اللَّهَ يَجْعَل لَّهُ مَخْرَجًا', ref: 'سورة الطلاق ٦٥: ٢' },
    { text: 'وَمَن يَتَّقِ اللَّهَ يَجْعَل لَّهُ مِنْ أَمْرِهِ يُسْرًا', ref: 'سورة الطلاق ٦٥: ٥' },
    { text: 'إِنَّ اللَّهَ يُحِبُّ التَّوَّابِينَ وَيُحِبُّ الْمُتَطَهِّرِينَ', ref: 'سورة البقرة ٢: ٢٢٢' },
    { text: 'قُلْ يَا عِبَادِي الَّذِينَ أَسْرَفُوا عَلَىٰ أَنفُسِهِمْ لَا تَقْنَطُوا مِن رَّحْمَةِ اللَّهِ ۚ إِنَّ اللَّهَ يَغْفِرُ الذُّنُوبَ جَمِيعًا', ref: 'سورة الزمر ٣٩: ٥٣' },
    { text: 'وَرَحْمَتِي وَسِعَتْ كُلَّ شَيْءٍ', ref: 'سورة الأعراف ٧: ١٥٦' },
    { text: 'إِنَّمَا يُوَفَّى الصَّابِرُونَ أَجْرَهُم بِغَيْرِ حِسَابٍ', ref: 'سورة الزمر ٣٩: ١٠' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا اسْتَعِينُوا بِالصَّبْرِ وَالصَّلَاةِ ۚ إِنَّ اللَّهَ مَعَ الصَّابِرِينَ', ref: 'سورة البقرة ٢: ١٥٣' },
    { text: 'وَالصَّابِرِينَ وَالصَّادِقِينَ وَالْقَانِتِينَ وَالْمُنفِقِينَ وَالْمُسْتَغْفِرِينَ بِالْأَسْحَارِ', ref: 'سورة آل عمران ٣: ١٧' },
    { text: 'قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِن شَرِّ مَا خَلَقَ ۝ وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ', ref: 'سورة الفلق ١١٣: ١–٥' },
    { text: 'قُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلَهِ النَّاسِ ۝ مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ', ref: 'سورة الناس ١١٤: ١–٦' },
    { text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ', ref: 'سورة البقرة ٢: ٢٥٥' },
    { text: 'أَقِمِ الصَّلَاةَ لِدُلُوكِ الشَّمْسِ إِلَىٰ غَسَقِ اللَّيْلِ وَقُرْآنَ الْفَجْرِ ۖ إِنَّ قُرْآنَ الْفَجْرِ كَانَ مَشْهُودًا', ref: 'سورة الإسراء ١٧: ٧٨' },
    { text: 'وَمِنَ اللَّيْلِ فَسَبِّحْهُ وَأَطْرَافَ النَّهَارِ لَعَلَّكَ تَرْضَى', ref: 'سورة طه ٢٠: ١٣٠' },
    { text: 'قُمِ اللَّيْلَ إِلَّا قَلِيلًا', ref: 'سورة المزمل ٧٣: ٢' },
    { text: 'أَمَّنَا هُوَ قَانِتٌ آنَاءَ اللَّيْلِ سَاجِدًا وَقَائِمًا يَحْذَرُ الْآخِرَةَ', ref: 'سورة الزمر ٣٩: ٩' },
    { text: 'إِنَّ رَبَّكَ يَعْلَمُ أَنَّكَ تَقُومُ أَدْنَىٰ مِّن ثُلُثَيِ اللَّيْلِ', ref: 'سورة المزمل ٧٣: ٢٠' },
    { text: 'وَاللَّيْلِ إِذَا أَدْبَرَ ۝ وَالصُّبْحِ إِذَا أَسْفَرَ', ref: 'سورة المدثر ٧٤: ٣٣–٣٤' },
    { text: 'وَأَشْرَقَتِ الْأَرْضُ بِنُورِ رَبِّهَا وَوُضِعَ الْكِتَابُ', ref: 'سورة الزمر ٣٩: ٦٩' },
    { text: 'يَا بَنِي آدَمَ خُذُوا زِينَتَكُمْ عِندَ كُلِّ مَسْجِدٍ', ref: 'سورة الأعراف ٧: ٣١' },
    { text: 'لَقَدْ أَفْلَحَ الْمُؤْمِنُونَ ۝ الَّذِينَ هُمْ فِي صَلَاتِهِمْ خَاشِعُونَ', ref: 'سورة المؤمنون ٢٣: ١–٢' },
    { text: 'وَالَّذِينَ هُمْ عَلَىٰ صَلَوَاتِهِمْ يُحَافِظُونَ', ref: 'سورة المؤمنون ٢٣: ٩' },
    { text: 'يَا أَيُّهَا النَّاسُ اعْبُدُوا رَبَّكُمُ الَّذِي خَلَقَكُمْ', ref: 'سورة البقرة ٢: ٢١' },
    { text: 'مَا أَصَابَ مِن مُّصِيبَةٍ إِلَّا بِإِذْنِ اللَّهِ ۚ وَمَن يُؤْمِن بِاللَّهِ يَهْدِ قَلْبَهُ', ref: 'سورة التغابن ٦٤: ١١' },
    { text: 'إِنَّا لِلَّهِ وَإِنَّا إِلَيْهِ رَاجِعُونَ', ref: 'سورة البقرة ٢: ١٥٦' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا كُونُوا قَوَّامِينَ لِلَّهِ شُهَدَاءَ بِالْقِسْطِ', ref: 'سورة المائدة ٥: ٨' },
    { text: 'إِنَّ اللَّهَ يَأْمُرُكُمْ أَن تُؤَدُّوا الْأَمَانَاتِ إِلَىٰ أَهْلِهَا', ref: 'سورة النساء ٤: ٥٨' },
    { text: 'وَقُولُوا لِلنَّاسِ حُسْنًا', ref: 'سورة البقرة ٢: ٨٣' },
    { text: 'إِنَّ اللَّهَ يَأْمُرُ بِالْعَدْلِ وَالْإِحْسَانِ', ref: 'سورة النحل ١٦: ٩٠' },
    { text: 'وَأَحْسِنُوا ۛ إِنَّ اللَّهَ يُحِبُّ الْمُحْسِنِينَ', ref: 'سورة البقرة ٢: ١٩٥' },
    { text: 'إِنَّمَا الْمُؤْمِنُونَ إِخْوَةٌ', ref: 'سورة الحجرات ٤٩: ١٠' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا لَا يَسْخَرْ قَوْمٌ مِّن قَوْمٍ', ref: 'سورة الحجرات ٤٩: ١١' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا اجْتَنِبُوا كَثِيرًا مِّنَ الظَّنِّ', ref: 'سورة الحجرات ٤٩: ١٢' },
    { text: 'وَلَا يَغْتَب بَّعْضُكُم بَعْضًا', ref: 'سورة الحجرات ٤٩: ١٢' },
    { text: 'إِنَّ اللَّهَ مَعَ الَّذِينَ اتَّقَوا وَّالَّذِينَ هُم مُّحْسِنُونَ', ref: 'سورة النحل ١٦: ١٢٨' },
    { text: 'اللَّهُ وَلِيُّ الَّذِينَ آمَنُوا يُخْرِجُهُم مِّنَ الظُّلُمَاتِ إِلَى النُّورِ', ref: 'سورة البقرة ٢: ٢٥٧' },
    { text: 'قَدْ نَرَىٰ تَقَلُّبَ وَجْهِكَ فِي السَّمَاءِ ۖ فَلَنُوَلِّيَنَّكَ قِبْلَةً تَرْضَاهَا', ref: 'سورة البقرة ٢: ١٤٤' },
    { text: 'وَلِلَّهِ عَلَى النَّاسِ حِجُّ الْبَيْتِ مَنِ اسْتَطَاعَ إِلَيْهِ سَبِيلًا', ref: 'سورة آل عمران ٣: ٩٧' },
    { text: 'لَّا يُكَلِّفُ اللَّهُ نَفْسًا إِلَّا وُسْعَهَا', ref: 'سورة البقرة ٢: ٢٨٦' },
    { text: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ', ref: 'سورة البقرة ٢: ٢٠١' },
    { text: 'كُلُّ مَنْ عَلَيْهَا فَانٍ ۝ وَيَبْقَىٰ وَجْهُ رَبِّكَ ذُو الْجَلَالِ وَالْإِكْرَامِ', ref: 'سورة الرحمن ٥٥: ٢٦–٢٧' },
    { text: 'خَلَقَ الْإِنسَانَ ۝ عَلَّمَهُ الْبَيَانَ', ref: 'سورة الرحمن ٥٥: ٣–٤' },
    { text: 'وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ', ref: 'سورة القمر ٥٤: ١٧' },
    { text: 'بَلْ هُوَ قُرْآنٌ مَّجِيدٌ ۝ فِي لَوْحٍ مَّحْفُوظٍ', ref: 'سورة البروج ٨٥: ٢١–٢٢' },
    { text: 'إِنَّا نَحْنُ نَزَّلْنَا الذِّكْرَ وَإِنَّا لَهُ لَحَافِظُونَ', ref: 'سورة الحجر ١٥: ٩' },
    { text: 'تَبَارَكَ الَّذِي بِيَدِهِ الْمُلْكُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ', ref: 'سورة الملك ٦٧: ١' },
    { text: 'سَبِّحِ اسْمَ رَبِّكَ الْأَعْلَى', ref: 'سورة الأعلى ٨٧: ١' },
    { text: 'اقْرَأْ بِاسْمِ رَبِّكَ الَّذِي خَلَقَ', ref: 'سورة العلق ٩٦: ١' },
    { text: 'وَالضُّحَى ۝ وَاللَّيْلِ إِذَا سَجَى', ref: 'سورة الضحى ٩٣: ١–٢' },
    { text: 'وَالتِّينِ وَالزَّيْتُونِ ۝ وَطُورِ سِينِينَ', ref: 'سورة التين ٩٥: ١–٢' },
    { text: 'إِذَا جَاءَ نَصْرُ اللَّهِ وَالْفَتْحُ ۝ وَرَأَيْتَ النَّاسَ يَدْخُلُونَ فِي دِينِ اللَّهِ أَفْوَاجًا', ref: 'سورة النصر ١١٠: ١–٢' },
    { text: 'فَمَن يَعْمَلْ مِثْقَالَ ذَرَّةٍ خَيْرًا يَرَهُ ۝ وَمَن يَعْمَلْ مِثْقَالَ ذَرَّةٍ شَرًّا يَرَهُ', ref: 'سورة الزلزلة ٩٩: ٧–٨' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا اذْكُرُوا اللَّهَ ذِكْرًا كَثِيرًا', ref: 'سورة الأحزاب ٣٣: ٤١' },
    { text: 'الَّذِينَ يَذْكُرُونَ اللَّهَ قِيَامًا وَقُعُودًا وَعَلَىٰ جُنُوبِهِمْ', ref: 'سورة آل عمران ٣: ١٩١' },
    { text: 'رَبِّ أَوْزِعْنِي أَنْ أَشْكُرَ نِعْمَتَكَ الَّتِي أَنْعَمْتَ عَلَيَّ وَعَلَىٰ وَالِدَيَّ', ref: 'سورة النمل ٢٧: ١٩' },
    { text: 'إِذْ أَوَى الْفِتْيَةُ إِلَى الْكَهْفِ فَقَالُوا رَبَّنَا آتِنَا مِن لَّدُنكَ رَحْمَةً', ref: 'سورة الكهف ١٨: ١٠' },
    { text: 'قَالَ إِنِّي عَبْدُ اللَّهِ آتَانِي الْكِتَابَ', ref: 'سورة مريم ١٩: ٣٠' },
    { text: 'يَا أَيُّهَا الْإِنسَانُ إِنَّكَ كَادِحٌ إِلَىٰ رَبِّكَ كَدْحًا فَمُلَاقِيهِ', ref: 'سورة الانشقاق ٨٤: ٦' },
    { text: 'إِنَّا فَتَحْنَا لَكَ فَتْحًا مُّبِينًا', ref: 'سورة الفتح ٤٨: ١' },
    { text: 'يَا أَيُّهَا الَّذِينَ آمَنُوا إِذَا نُودِيَ لِلصَّلَاةِ مِن يَوْمِ الْجُمُعَةِ فَاسْعَوْا إِلَىٰ ذِكْرِ اللَّهِ وَذَرُوا الْبَيْعَ ۚ ذَٰلِكُمْ خَيْرٌ لَّكُمْ إِن كُنتُمْ تَعْلَمُونَ', ref: 'سورة الجمعة ٦٢: ١٠' },
    { text: 'إِنَّ فِي خَلْقِ السَّمَاوَاتِ وَالْأَرْضِ وَاخْتِلَافِ اللَّيْلِ وَالنَّهَارِ لَآيَاتٍ لِّأُولِي الْأَلْبَابِ', ref: 'سورة آل عمران ٣: ١٩٠' },
    { text: 'فَأَمَّا الْيَتِيمَ فَلَا قَهَرْ ۝ وَأَمَّا السَّائِلَ فَلَا نَهَرْ ۝ وَأَمَّا بِنِعْمَةِ رَبِّكَ فَحَدِّثْ', ref: 'سورة الضحى ٩٣: ٩–١١' },
    { text: 'وَلَا تَقُولُوا لِمَا تَصِفُ أَلْسِنَتُكُمُ الْكَذَبَ هَٰذَا حَلَالٌ وَهَٰذَا حَرَامٌ', ref: 'سورة النحل ١٦: ١١٦' },
    { text: 'وَقَدْ خَابَ مَن دَسَّاها', ref: 'سورة الشمس ٩١: ١٠' },
    { text: 'وَنَفْسٍ وَمَا سَوَّاها ۝ فَأَلْهَمَهَا فُجُورَهَا وَتَقْوَاهَا', ref: 'سورة الشمس ٩١: ٧–٨' },
    { text: 'إِنَّ الَّذِينَ يَتْلُونَ كِتَابَ اللَّهِ وَأَقَامُوا الصَّلَاةَ وَأَنفَقُوا مِمَّا رَزَقْنَاهُمْ سِرًّا وَعَلَانِيَةً يَرْجُونَ تِجَارَةً لَّن تَبُورَ', ref: 'سورة فاطر ٣٥: ٢٩' },
    { text: 'لَّقَدْ رَضِيَ اللَّهُ عَنِ الْمُؤْمِنِينَ إِذْ يُبَايِعُونَكَ تَحْتَ الشَّجَرَةِ', ref: 'سورة الفتح ٤٨: ١٨' },
    { text: 'سَلَامٌ عَلَيْكُمْ طِبْتُمْ فَادْخُلُوهَا خَالِدِينَ', ref: 'سورة الزمر ٣٩: ٧٣' },
    { text: 'جَنَّاتُ عَدْنٍ يَدْخُلُونَهَا وَمَن صَلَحَ مِنْ آبَائِهِمْ وَأَزْوَاجِهِمْ وَذُرِّيَّاتِهِمْ', ref: 'سورة الرعد ١٣: ٢٣' }
  ];

  // مكتبة أحاديث صحيحة أو معروفة، مع مصدرها وراويها لتسهيل الرجوع إليها.
  const SPIRITUAL_HADITHS = [
    { text: 'بُنِيَ الْإِسْلَامُ عَلَى خَمْسٍ: شَهَادَةِ أَنْ لَا إِلَهَ إِلَّا اللَّهُ وَأَنَّ مُحَمَّدًا رَسُولُ اللَّهِ، وَإِقَامِ الصَّلَاةِ، وَإِيتَاءِ الزَّكَاةِ، وَالْحَجِّ، وَصَوْمِ رَمَضَانَ', ref: 'متفق عليه عن عبد الله بن عمر رضي الله عنهما' },
    { text: 'أَيُّ الْعَمَلِ أَحَبُّ إِلَى اللَّهِ؟ قَالَ: الصَّلَاةُ لِوَقْتِهَا، ثُمَّ بِرُّ الْوَالِدَيْنِ، ثُمَّ الْجِهَادُ فِي سَبِيلِ اللَّهِ', ref: 'متفق عليه عن عبد الله بن مسعود رضي الله عنه' },
    { text: 'قَالَ رَسُولُ اللَّهِ ﷺ: الْإِيمَانُ أَنْ تُؤْمِنَ بِاللَّهِ وَمَلَائِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ وَالْيَوْمِ الْآخِرِ، وَتُؤْمِنَ بِالْقَدَرِ خَيْرِهِ وَشَرِّهِ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'مَن كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الْآخِرِ فَلْيَقُلْ خَيْرًا أَوْ لِيَصْمُتْ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'الْمُسْلِمُ مَن سَلِمَ الْمُسْلِمُونَ مِن لِّسَانِهِ وَيَدِهِ', ref: 'متفق عليه عن عبد الله بن عمرو رضي الله عنهما' },
    { text: 'خَيْرُكُمْ مَن تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ', ref: 'رواه البخاري عن عثمان بن عفان رضي الله عنه' },
    { text: 'الدِّينُ النَّصِيحَةُ', ref: 'رواه مسلم عن تميم الداري رضي الله عنه' },
    { text: 'الْإِيمَانُ بَضْعٌ وَسِتُّونَ شُعْبَةً، وَالْحَيَاءُ شُعْبَةٌ مِنَ الْإِيمَانِ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'لَا يُؤْمِنُ أَحَدُكُمْ حَتَّى يُحِبَّ لِأَخِيهِ مَا يُحِبُّ لِنَفْسِهِ', ref: 'متفق عليه عن أنس بن مالك رضي الله عنه' },
    { text: 'مَن ذَكَرَ اللَّهَ فِي نَفْسِهِ ذَكَرَهُ اللَّهُ فِي نَفْسِهِ، وَمَن ذَكَرَهُ فِي مَلَأٍ ذَكَرَهُ اللَّهُ فِي مَلَأٍ خَيْرٍ مِنْهُم', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'كَلِمَتَانِ خَفِيفَتَانِ عَلَى اللِّسَانِ، ثَقِيلَتَانِ فِي الْمِيزَانِ، حَبِيبَتَانِ إِلَى الرَّحْمَنِ: سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ', ref: 'رواه أبو داود عن عبد الله بن مسعود رضي الله عنه' },
    { text: 'مَن قَالَ: سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، مِائَةَ مَرَّةٍ، حُطَّتْ خَطَايَاهُ وَإِن كَانَتْ مِثْلَ زَبَدِ الْبَحْرِ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'أَفْضَلُ الذِّكْرِ لَا إِلَهَ إِلَّا اللَّهُ', ref: 'رواه الترمذي عن جابر بن سمرة رضي الله عنه' },
    { text: 'مَن قَالَ: لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، مِائَةَ مَرَّةٍ، كَانَتْ لَهُ عَدْلَ عَشَرَةِ رِقَابٍ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'إِنَّمَا الصَّبْرُ عِنْدَ الصَّدْمَةِ الْأُولَى', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'عَجَبًا لِرَجُلٍ مُؤْمِنٍ، إِنَّ أَمْرَهُ كُلَّهُ لَهُ خَيْرٌ، وَلَيْسَ ذَٰلِكَ لِأَحَدٍ إِلَّا لِلْمُؤْمِنِ', ref: 'رواه مسلم عن صهيب الرومي رضي الله عنه' },
    { text: 'لَا يَزَالُ الْبَلَاءُ بِالْمُؤْمِنِ حَتَّى يَمْشِيَ عَلَى الْأَرْضِ وَمَا عَلَيْهِ خَطِيئَةٌ', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'إِذَا أَحَبَّ اللَّهُ عَبْدًا ابْتَلَاهُ', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'كُلُّ بَنِي آدَمَ خَطَّاءٌ، وَخَيْرُ الْخَطَّاءِينَ التَّوَّابُونَ', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'يَا أَيُّهَا النَّاسُ، تُوبُوا إِلَى اللَّهِ فَإِنِّي أَتُوبُ إِلَيْهِ فِي الْيَوْمِ مِائَةَ مَرَّةٍ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'مَن لَا يَرْحَمُ النَّاسَ لَا يَرْحَمُهُ اللَّهُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'الرُّحَمَاءُ يَرْحَمُهُمُ الرَّحْمَنُ، ارْحَمُوا مَن فِي الْأَرْضِ يَرْحَمْكُم مَن فِي السَّمَاءِ', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'لَوْ تَوَكَّلْتُمْ عَلَى اللَّهِ حَقَّ تَوَكُّلِهِ لَرَزَقَكُمْ كَمَا يَرْزُقُ الطَّيْرَ تَغْدُو خِيَاصًا وَتَرُوحُ بِطَانًا', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْجُبْنِ وَالْبُخْلِ، وَضَلَعِ الدَّيْنِ وَغَلَبَةِ الرِّجَالِ', ref: 'رواه البخاري عن أبي هريرة رضي الله عنه' },
    { text: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْهُدَى وَالتُّقَى وَالْعَفَافَ وَالْغِنَى', ref: 'رواه مسلم عن أنس بن مالك رضي الله عنه' },
    { text: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا وَرِزْقًا طَيِّبًا وَعَمَلًا مُتَقَبَّلًا', ref: 'رواه مسلم عن أم سلمة رضي الله عنها' },
    { text: 'مَن يُرِدِ اللَّهُ بِهِ خَيْرًا يُفَقِّهْهُ فِي الدِّينِ', ref: 'متفق عليه عن معاوية بن أبي سفيان رضي الله عنه' },
    { text: 'مَن كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الْآخِرِ فَلْيُكْرِمْ ضَيْفَهُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'مَن كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الْآخِرِ فَلْيَصِلْ رَحِمَهُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'مَن كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الْآخِرِ فَلَا يُؤْذِ جَارَهُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'تَبَسُّمُكَ فِي وَجْهِ أَخِيكَ لَكَ صَدَقَةٌ', ref: 'رواه الترمذي عن أبي ذر الغفاري رضي الله عنه' },
    { text: 'مَن سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا سَهَّلَ اللَّهُ لَهُ بِهِ طَرِيقًا إِلَى الْجَنَّةِ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'حَقُّ الْمُسْلِمِ عَلَى الْمُسْلِمِ خَمْسٌ: رَدُّ السَّلَامِ، وَعِيَادَةُ الْمَرِيضِ، وَاتِّبَاعُ الْجَنَازَةِ، وَإِجَابَةُ الدَّعْوَةِ، وَتَشْمِيتُ الْعَاطِسِ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'إِذَا عَطَسَ أَحَدُكُمْ فَلْيَقُلْ: الْحَمْدُ لِلَّهِ، وَلْيَقُلْ لَهُ مَنْ عِنْدَهُ: يَرْحَمُكَ اللَّهُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'لَا يَجِلُّ لِمُسْلِمٍ أَنْ يَهْجُرَ أَخَاهُ فَوْقَ ثَلَاثِ لَيَالٍ', ref: 'متفق عليه عن أنس بن مالك رضي الله عنه' },
    { text: 'إِنَّ مِنْ أَحَبِّكُمْ إِلَيَّ وَأَقْرَبِكُمْ مِنِّي مَجْلِسًا يَوْمَ الْقِيَامَةِ أَحَاسِنَكُمْ أَخْلَاقًا', ref: 'رواه الترمذي عن جابر بن عبد الله رضي الله عنهما' },
    { text: 'أَكْمَلُ الْمُؤْمِنِينَ إِيمَانًا أَحْسَنُهُمْ خُلُقًا', ref: 'رواه الترمذي عن أبي هريرة رضي الله عنه' },
    { text: 'اسْتَوْصُوا بِالنِّسَاءِ خَيْرًا', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'صَلُّوا كَمَا رَأَيْتُمُونِي أُصَلِّي', ref: 'رواه البخاري عن جابر بن سمرة رضي الله عنه' },
    { text: 'أَوَّلُ مَا يُحَاسَبُ بِهِ الْعَبْدُ يَوْمَ الْقِيَامَةِ الصَّلَاةُ', ref: 'رواه الترمذي عن أبي هريرة رضي الله عنه' },
    { text: 'الصَّلَوَاتُ الْخَمْسُ، وَالْجُمُعَةُ إِلَى الْجُمُعَةِ، وَرَمَضَانُ إِلَى رَمَضَانَ، مُكَفِّرَاتٌ لِمَا بَيْنَهُنَّ إِذَا اجْتُنِبَتِ الْكَبَائِرُ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'مَا بَيْنَ الْأَذَانِ وَالْإِقَامَةِ صَلَاةٌ، فَمَنْ شَاءَ فَلْيُصَلِّ', ref: 'متفق عليه عن أنس بن مالك رضي الله عنه' },
    { text: 'إِذَا نُودِيَ لِلصَّلَاةِ أَدْبَرَ الشَّيْطَانُ وَلَهُ ضُرَاطٌ حَتَّى يَقْضِيَ الصَّلَاةَ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'مَن نَامَ عَنْ صَلَاةٍ أَوْ نَسِيهَا فَلْيُصَلِّهَا إِذَا ذَكَرَهَا، لَا كَفَّارَةَ لَهَا إِلَّا ذَلِكَ', ref: 'رواه مسلم عن أنس بن مالك رضي الله عنه' },
    { text: 'الْعَهْدُ الَّذِي بَيْنَنَا وَبَيْنَهُمُ الصَّلَاةُ، فَمَنْ تَرَكَهَا فَقَدْ كَفَرَ', ref: 'رواه الترمذي عن بريدة بن الحصيب رضي الله عنه' },
    { text: 'مَا زَالَ الْعَبْدُ فِي صَلَاةٍ مَا دَامَ فِي مَسْجِدِهِ يَنْتَظِرُ الصَّلَاةَ، يَقُولُ: اللَّهُمَّ اغْفِرْ لِي، اللَّهُمَّ ارْحَمْنِي', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'إِذَا أُقِيمَتِ الصَّلَاةُ فَلَا تَأْتُوهَا تَسْعَوْنَ، وَأْتُوهَا تَمْشُونَ وَعَلَيْكُمُ السَّكِينَةُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'إِذَا سَمِعْتُمُ النِّدَاءَ فَقُولُوا مِثْلَ مَا يَقُولُ الْمُؤَذِّنُ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'مَا نَقَصَتْ صَدَقَةٌ مِنْ مَالٍ، وَمَا زَادَ اللَّهُ عَبْدًا بِعَفْوٍ إِلَّا عِزًّا', ref: 'رواه الترمذي عن أبي هريرة رضي الله عنه' },
    { text: 'اللَّهُمَّ مَا أَصْبَحَ بِنَا مِنْ نِعْمَةٍ أَوْ بِأَحَدٍ مِنْ خَلْقِكَ، فَإِنَّهَا مِنْكَ وَحْدَكَ لَا شَرِيكَ لَكَ، فَلَكَ الْحَمْدُ وَلَكَ الشُّكْرُ', ref: 'رواه أبو داود عن أنس بن مالك رضي الله عنه' },
    { text: 'الْمَرْءُ عَلَى دِينِ خَلِيلِهِ، فَلْيَنظُرْ أَحَدُكُمْ مَنْ يُخَلِّلُ', ref: 'رواه الترمذي عن أبي هريرة رضي الله عنه' },
    { text: 'لَا تَحْقِرَنَّ مِنَ الْمَعْرُوفِ شَيْئًا، وَلَوْ أَنْ تَلْقَى أَخَاكَ بِوَجْهٍ طَلْقٍ', ref: 'رواه الترمذي عن أبي ذر رضي الله عنه' },
    { text: 'إِنَّ اللَّهَ جَمِيلٌ يُحِبُّ الْجَمَالَ', ref: 'رواه مسلم عن عبد الله بن مسعود رضي الله عنه' },
    { text: 'خَيْرُ يَوْمٍ طَلَعَتْ فِيهِ الشَّمْسُ يَوْمُ الْجُمُعَةِ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'اللَّهُمَّ أَعُوذُ بِكَ مِنَ الكَسَلِ وَالْجُبْنِ، وَمِنْ شَرِّ مَا أَتَى بِهِ اللَّيْلُ', ref: 'رواه مسلم عن أنس بن مالك رضي الله عنه' },
    { text: 'اللَّهُمَّ اجْعَلْ لِي فِي كُلِّ ضِيقٍ فَرَجًا، وَفِي كُلِّ هَمٍّ مَخْرَجًا', ref: 'رواه أبو داود عن ابن مسعود رضي الله عنه' },
    { text: 'مَن تَصَبَّرَ عَلَى مُصِيبَةٍ أَجَرَهُ اللَّهُ عَلَيْهَا', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' },
    { text: 'مَن كَانَ فِي حَاجَةِ أَخِيهِ كَانَ اللَّهُ فِي حَاجَتِهِ', ref: 'متفق عليه عن عبد الله بن عمر رضي الله عنهما' },
    { text: 'لَا يَزَالُ الْمُسْلِمُ يُسَأَلُ عَنْ أُمُورٍ مُبْهَمَاتٍ حَتَّى يَكُفَّ عَن ذِكْرِهِنَّ', ref: 'رواه مسلم عن أبي هريرة رضي الله عنه' },
    { text: 'مَن قَالَ: رَضِيتُ بِاللَّهِ رَبًّا، وَبِالْإِسْلَامِ دِينًا، وَبِمُحَمَّدٍ ﷺ نَبِيًّا، وَجَبَتْ لَهُ الْجَنَّةُ', ref: 'رواه أحمد عن أنس بن مالك رضي الله عنه' },
    { text: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْعُجْرِ وَالْبُخْرِ', ref: 'رواه مسلم عن يزيد بن الأسود رضي الله عنه' },
    { text: 'إِنَّ لِلَّهِ تِسْعًا وَتِسْعِينَ اسْمًا، مَن أَحْصَاهَا دَخَلَ الْجَنَّةَ', ref: 'متفق عليه عن أبي هريرة رضي الله عنه' },
    { text: 'أَفْضَلُ مَا قِيلَ وَقِيلَ: لَا إِلَهَ إِلَّا اللَّهُ', ref: 'رواه الترمذي عن أنس بن مالك رضي الله عنه' }
  ];

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function deepMerge(base, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
    const out = Array.isArray(base) ? base.slice() : { ...base };
    for (const [key, value] of Object.entries(patch)) {
      if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object') {
        out[key] = deepMerge(base[key], value);
      } else if (value !== undefined) {
        out[key] = value;
      }
    }
    return out;
  }

  function latinDigits(value) {
    return String(value).replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  }

  function arabicDigits(value) {
    return String(value).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
  }

  function normalizeArabic(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[ًٌٍَُِّْـ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizePreAdhanMinutes(value) {
    const minutes = Number(value);
    return PRE_ADHAN_OPTIONS.includes(minutes) ? minutes : DEFAULT_SETTINGS.preAdhanMinutes;
  }

  function normalizeFocusLeadMinutes(value) {
    const minutes = Number(value);
    return FOCUS_LEAD_OPTIONS.includes(minutes) ? minutes : DEFAULT_SETTINGS.focusLeadMinutes;
  }

  function normalizeFocusDurationMinutes(value) {
    const minutes = Number(value);
    return FOCUS_DURATION_OPTIONS.includes(minutes) ? minutes : DEFAULT_SETTINGS.focusDurationMinutes;
  }

  function normalizePopupPosition(value) {
    const number = Number(value);
    return Number.isFinite(number) ? clamp(Math.round(number), 0, 100) : DEFAULT_SETTINGS.popupPosition;
  }

  function normalizeTaskbarPosition(value) {
    const number = Number(value);
    return Number.isFinite(number) ? clamp(Math.round(number), 0, 100) : DEFAULT_SETTINGS.taskbarPosition;
  }

  function isValidTimeZone(timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format();
      return true;
    } catch {
      return false;
    }
  }

  function cityDateParts(date, timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(date);
      const get = (type) => Number(parts.find((part) => part.type === type)?.value);
      return { year: get('year'), month: get('month'), day: get('day') };
    } catch {
      const value = new Date(date);
      return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() };
    }
  }

  const tzDateParts = cityDateParts;

  function dateKey(parts) {
    return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  }

  function dateAtUtcNoon(parts) {
    return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0, 0));
  }

  function addDays(date, days) {
    return new Date(date.getTime() + days * 86_400_000);
  }

  function anchorForDate(timeZone, addDaysCount = 0, now = Date.now()) {
    const { year, month, day } = cityDateParts(new Date(now), timeZone);
    return new Date(year, month - 1, day + addDaysCount, 12, 0, 0, 0);
  }

  function monthAnchor(year, month, day) {
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }

  function formatGregorian(date) {
    try {
      return latinDigits(
        new Intl.DateTimeFormat('ar-u-nu-latn', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
        }).format(date)
      );
    } catch {
      return '—';
    }
  }

  function formatHijri(date) {
    try {
      return latinDigits(
        new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
          day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
        }).format(date)
      );
    } catch {
      return '—';
    }
  }

  function formatHijriDay(date) {
    try {
      return latinDigits(
        new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
          day: 'numeric', timeZone: 'UTC'
        }).format(date)
      );
    } catch {
      return '—';
    }
  }

  function formatMonthYear(year, month) {
    try {
      return latinDigits(
        new Intl.DateTimeFormat('ar-u-nu-latn', {
          month: 'long', year: 'numeric', timeZone: 'UTC'
        }).format(new Date(Date.UTC(year, month - 1, 15, 12)))
      );
    } catch {
      return `${month}/${year}`;
    }
  }

  function weekdayName(date) {
    try {
      return latinDigits(
        new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', timeZone: 'UTC' }).format(date)
      );
    } catch {
      return '—';
    }
  }

  function timeParts(iso, settings) {
    if (!iso) return { text: '—', period: '' };
    const timeZone = settings?.location?.timezone || 'UTC';
    const use12 = settings?.timeFormat !== '24';
    try {
      const options = use12
        ? { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }
        : { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
      const parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(new Date(iso));
      const hour = parts.find((part) => part.type === 'hour')?.value || '--';
      const minute = parts.find((part) => part.type === 'minute')?.value || '--';
      return { text: `${hour}:${minute}`, period: '' };
    } catch {
      return { text: '—', period: '' };
    }
  }

  function displayTime(iso, settings) {
    return timeParts(iso, settings).text;
  }

  function formatTime(iso, settings) {
    return displayTime(iso, settings);
  }

  function time24(iso, settings) {
    if (!iso) return '—';
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: settings?.location?.timezone || 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(new Date(iso));
      const hour = parts.find((part) => part.type === 'hour')?.value || '--';
      const minute = parts.find((part) => part.type === 'minute')?.value || '--';
      return `${hour}:${minute}`;
    } catch {
      return '—';
    }
  }

  function formatCountdown(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
  }

  function formatAdhanCountdown(iso, now = Date.now()) {
    if (!iso) return '';
    const ms = Date.parse(iso) - now;
    if (!Number.isFinite(ms)) return '';
    const minutes = Math.max(0, Math.round(ms / 60_000));
    if (minutes <= 0) return 'الآن';
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours > 0 && rest > 0) return `${hours}س ${rest}د`;
    if (hours > 0) return `${hours}س`;
    return `${rest}د`;
  }

  function humanRemaining(ms) {
    const totalMinutes = Math.max(0, Math.ceil(ms / 60_000));
    if (totalMinutes <= 0) return 'أقل من دقيقة';
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const hourText = hours === 0 ? '' : hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتان'
      : hours <= 10 ? `${hours} ساعات` : `${hours} ساعة`;
    const minuteText = minutes === 0 ? '' : minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتان'
      : minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`;
    return [hourText, minuteText].filter(Boolean).join(' و ') || 'أقل من دقيقة';
  }

  function resolveMethodId(settings, availableMethods) {
    const requested = settings?.method;
    const exists = !availableMethods
      || (typeof availableMethods === 'object' && availableMethods[requested] !== undefined)
      || (Array.isArray(availableMethods) && availableMethods.includes(requested));
    if (requested && requested !== 'auto' && exists) return requested;
    const code = String(settings?.location?.countryCode || '').toUpperCase();
    return COUNTRY_METHOD[code] || 'MuslimWorldLeague';
  }

  const HIJRI_MONTH = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
    month: 'numeric', timeZone: 'UTC'
  });

  // تقويم أم القرى يؤخّر العشاء في السعودية إلى 120 دقيقة بعد المغرب طوال رمضان.
  function isSaudiRamadan(settings, methodId, anchor) {
    if (methodId !== 'UmmAlQura' || !anchor) return false;
    if (String(settings?.location?.countryCode || '').toUpperCase() !== 'SA') return false;
    const noon = dateAtUtcNoon({
      year: anchor.getFullYear(), month: anchor.getMonth() + 1, day: anchor.getDate()
    });
    const month = HIJRI_MONTH.formatToParts(addDays(noon, Number(settings.hijriOffset) || 0))
      .find((part) => part.type === 'month')?.value;
    return Number(month) === 9;
  }

  function buildParams(lib, settings, anchor) {
    const { CalculationMethod, Madhab, HighLatitudeRule } = lib;
    const methodId = resolveMethodId(settings, CalculationMethod);
    const factory = CalculationMethod[methodId] || CalculationMethod.MuslimWorldLeague;
    const params = factory();
    params.madhab = settings?.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
    params.highLatitudeRule = settings?.highLatitude === 'seventh'
      ? HighLatitudeRule.SeventhOfTheNight
      : settings?.highLatitude === 'twilight'
        ? HighLatitudeRule.TwilightAngle
        : HighLatitudeRule.MiddleOfTheNight;
    if (isSaudiRamadan(settings, methodId, anchor)) params.adjustments.isha += 30;
    return params;
  }

  // فرق المنطقة الزمنية عن UTC بالدقائق عند لحظة معيّنة.
  function zonedOffsetMinutes(date, timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).formatToParts(date);
      const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
      const asUtc = Date.UTC(
        get('year'),
        get('month') - 1,
        get('day'),
        get('hour'),
        get('minute'),
        get('second')
      );
      return Math.round((asUtc - date.getTime()) / 60_000);
    } catch {
      return -date.getTimezoneOffset();
    }
  }

  // adhan تُرجع لحظات UTC مطلقة مهما كانت منطقة الجهاز، فلا يلزم أي تصحيح؛
  // المنطقة الزمنية للمدينة تُستخدم عند العرض وتحديد اليوم فقط.
  function calculateForAnchor(lib, settings, anchor) {
    const { Coordinates, PrayerTimes } = lib;
    const coords = new Coordinates(settings.location.lat, settings.location.lng);
    const times = new PrayerTimes(coords, anchor, buildParams(lib, settings, anchor));
    const out = {};
    for (const key of PRAYER_KEYS) {
      const value = times[key];
      if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
        out[key] = null;
      } else {
        out[key] = value.toISOString();
      }
    }
    return out;
  }

  function buildDayPayload(lib, settings, options = {}) {
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const tz = settings.location.timezone || 'UTC';
    const dayTimes = (offset) => calculateForAnchor(lib, settings, anchorForDate(tz, offset, now));
    const times = dayTimes(0);
    const yesterday = dayTimes(-1);

    // تسلسل زمني متصل عبر الأيام: العشاء قد تدخل بعد منتصف الليل صيفاً في المدن
    // الشمالية، فتبقى عشاء الأمس هي القادمة حتى يدخل وقتها.
    const timeline = [
      { key: 'maghrib', iso: yesterday.maghrib },
      { key: 'isha', iso: yesterday.isha },
      ...NEXT_KEYS.map((key) => ({ key, iso: times[key] })),
      { key: 'fajr', iso: dayTimes(1).fajr, tomorrow: true }
    ]
      .filter((item) => item.iso)
      .sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso));
    const next = timeline.find((item) => Date.parse(item.iso) > now);
    const prev = timeline.filter((item) => Date.parse(item.iso) <= now).pop();

    const nextKey = next?.key || 'fajr';
    const nextIso = next?.iso || null;
    const nextIsTomorrow = next ? !!next.tomorrow : true;
    const prevKey = prev?.key || 'isha';
    const prevIso = prev?.iso || null;

    const methodId = resolveMethodId(settings, lib.CalculationMethod);
    return {
      now,
      dateKey: dateKey(cityDateParts(new Date(now), tz)),
      timezone: tz,
      location: { ...settings.location },
      methodId,
      methodLabel: METHOD_LABELS[methodId] || METHOD_LABELS.MuslimWorldLeague,
      madhab: settings.madhab,
      times,
      next: {
        key: nextKey,
        name: PRAYER_NAMES[nextKey],
        timeISO: nextIso,
        prevKey,
        prevName: PRAYER_NAMES[prevKey],
        prevTimeISO: prevIso,
        tomorrow: nextIsTomorrow
      }
    };
  }

  // مواقيت الأمس واليوم بتوقيت المدينة: تنبيهات ليلة الأمس قد تحين بعد منتصف الليل.
  function recentDays(lib, settings, options = {}) {
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const tz = settings.location.timezone || 'UTC';
    return [-1, 0].map((offset) => {
      const anchor = anchorForDate(tz, offset, now);
      return {
        dateKey: dateKey({ year: anchor.getFullYear(), month: anchor.getMonth() + 1, day: anchor.getDate() }),
        times: calculateForAnchor(lib, settings, anchor)
      };
    });
  }

  function monthData(lib, settings, year, month) {
    const daysInMonth = new Date(year, month, 0).getDate();
    const days = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      days.push({ day, times: calculateForAnchor(lib, settings, monthAnchor(year, month, day)) });
    }
    const methodId = resolveMethodId(settings, lib.CalculationMethod);
    return {
      year,
      month,
      timezone: settings.location.timezone,
      methodId,
      methodLabel: METHOD_LABELS[methodId],
      location: { ...settings.location },
      days
    };
  }

  function notificationSchedule(settings, payload, options = {}) {
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    if (!settings.notifications || !payload?.times) return [];
    const preMinutes = normalizePreAdhanMinutes(settings.preAdhanMinutes);
    const dayNumber = Number(String(payload.dateKey || '').replace(/-/g, '')) % 1_000_000;
    const entries = [];

    NEXT_KEYS.forEach((key, index) => {
      const iso = payload.times[key];
      const adhanMs = Date.parse(iso);
      if (!Number.isFinite(adhanMs) || adhanMs <= now) return;
      const base = dayNumber * 10 + index;
      const body = `${formatTime(iso, settings)} — ${settings.location.name}`;

      if (preMinutes > 0) {
        const preMs = adhanMs - preMinutes * 60_000;
        if (preMs > now + 1000) {
          entries.push({
            id: base * 10 + 1,
            at: preMs,
            kind: 'pre',
            prayerKey: key,
            title: `بعد ${preMinutes} دقائق: صلاة ${PRAYER_NAMES[key]}`,
            body,
            sound: settings.sound
          });
        }
      }
      entries.push({
        id: base * 10 + 2,
        at: adhanMs,
        kind: 'adhan',
        prayerKey: key,
        title: `حان وقت صلاة ${PRAYER_NAMES[key]}`,
        body,
        sound: settings.sound
      });
    });

    return entries.sort((a, b) => a.at - b.at);
  }

  // عند وجود حد للنظام (iOS: 64) نُبقي التنبيه المسبق للأيام القريبة فقط،
  // ونعطي بقية السعة لتنبيهات الأذان كي تغطي أطول مدة ممكنة.
  function limitNotifications(entries, max) {
    if (entries.length <= max) return entries;
    const pre = entries.filter((entry) => entry.kind === 'pre').slice(0, Math.min(15, Math.floor(max / 4)));
    const adhan = entries.filter((entry) => entry.kind === 'adhan').slice(0, max - pre.length);
    return [...pre, ...adhan].sort((a, b) => a.at - b.at);
  }

  function distanceKm(a, b) {
    const rad = (value) => (Number(value) * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
      + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function nearestCity(cities, point, maxKm = 300) {
    let best = null;
    let bestKm = maxKm;
    for (const city of cities || []) {
      const km = distanceKm(point, city);
      if (km <= bestKm) {
        best = city;
        bestKm = km;
      }
    }
    return best;
  }

  function focusSchedule(settings, payload) {
    const adhanMs = Date.parse(payload?.timeISO);
    if (!Number.isFinite(adhanMs)) return null;
    const leadMinutes = normalizeFocusLeadMinutes(settings.focusLeadMinutes);
    const durationMinutes = normalizeFocusDurationMinutes(settings.focusDurationMinutes);
    const startsAt = adhanMs - leadMinutes * 60_000;
    const endsAt = startsAt + durationMinutes * 60_000;
    const dismissAtAdhan = settings.focusDismissOnAdhan !== false && leadMinutes > 0;
    const closeAt = dismissAtAdhan ? Math.min(endsAt, adhanMs) : endsAt;
    return {
      startsAt,
      endsAt,
      closeAt,
      noticeAt: settings.focusCloseNotice ? closeAt - 30_000 : null,
      leadMinutes,
      durationMinutes,
      dismissAtAdhan
    };
  }

  function sanitizeLocation(location, lib = {}) {
    if (!location || typeof location !== 'object') return null;
    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return null;
    }
    let timezone = typeof location.timezone === 'string' ? location.timezone : null;
    if (!timezone || !isValidTimeZone(timezone)) {
      try {
        timezone = typeof lib.tzlookup === 'function' ? lib.tzlookup(lat, lng) : 'UTC';
      } catch {
        timezone = 'UTC';
      }
    }
    if (!isValidTimeZone(timezone)) timezone = 'UTC';
    return {
      name: String(location.name || 'موقعي').slice(0, 120),
      country: String(location.country || '').slice(0, 120),
      countryCode: String(location.countryCode || '').toUpperCase().slice(0, 2),
      lat,
      lng,
      timezone,
      source: ['ip', 'manual', 'search', 'default'].includes(location.source) ? location.source : 'manual'
    };
  }

  function spiritualPool(kind) {
    return kind === 'verse' ? SPIRITUAL_VERSES : SPIRITUAL_HADITHS;
  }

  function spiritualEntry(kind, index = 0) {
    const pool = spiritualPool(kind);
    return pool[index % pool.length] || pool[0];
  }

  // خطوة واحدة في المكتبة كاملة مع تخطي النص المكرر المجاور.
  function advanceSpiritualIndex(kind, index = 0) {
    const pool = spiritualPool(kind);
    if (pool.length <= 1) return 0;
    const currentText = pool[index % pool.length]?.text;
    let next = (index + 1) % pool.length;
    for (let offset = 0; offset < pool.length; offset += 1) {
      if (pool[next]?.text !== currentText) break;
      next = (next + 1) % pool.length;
    }
    return next;
  }

  function withAdhan(lib) {
    return {
      resolveMethodId: (settings) => resolveMethodId(settings, lib?.CalculationMethod),
      buildParams: (settings) => buildParams(lib, settings),
      calculateForAnchor: (settings, anchor) => calculateForAnchor(lib, settings, anchor),
      buildDayPayload: (settings, opts) => buildDayPayload(lib, settings, opts),
      recentDays: (settings, opts) => recentDays(lib, settings, opts),
      monthData: (settings, year, month) => monthData(lib, settings, year, month),
      sanitizeLocation: (location) => sanitizeLocation(location, lib)
    };
  }

  return {
    limitNotifications,
    distanceKm,
    nearestCity,
    PRAYER_KEYS,
    NEXT_KEYS,
    PRAYERS,
    PRAYER_NAMES,
    METHOD_LABELS,
    COUNTRY_METHOD,
    DEFAULT_SETTINGS,
    SOUND_FILES,
    SOUND_LABELS,
    VALID_SOUNDS,
    PRE_ADHAN_OPTIONS,
    FOCUS_LEAD_OPTIONS,
    FOCUS_DURATION_OPTIONS,
    THEME_META,
    THEME_OPTIONS,
    SPIRITUAL_PERIODS,
    SPIRITUAL_VERSES,
    SPIRITUAL_HADITHS,
    clamp,
    deepMerge,
    latinDigits,
    arabicDigits,
    normalizeArabic,
    normalizePreAdhanMinutes,
    normalizeFocusLeadMinutes,
    normalizeFocusDurationMinutes,
    normalizePopupPosition,
    normalizeTaskbarPosition,
    isValidTimeZone,
    zonedOffsetMinutes,
    cityDateParts,
    tzDateParts,
    dateKey,
    dateAtUtcNoon,
    addDays,
    anchorForDate,
    monthAnchor,
    formatGregorian,
    formatHijri,
    formatHijriDay,
    formatMonthYear,
    weekdayName,
    timeParts,
    displayTime,
    formatTime,
    time24,
    formatCountdown,
    formatAdhanCountdown,
    humanRemaining,
    resolveMethodId,
    buildParams,
    calculateForAnchor,
    buildDayPayload,
    monthData,
    notificationSchedule,
    focusSchedule,
    sanitizeLocation,
    spiritualPool,
    spiritualEntry,
    advanceSpiritualIndex,
    withAdhan
  };
});
