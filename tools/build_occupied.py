"""Add the occupied territories (as international law sees them) to data/places.json as regions.

    python tools/patch_borders.py ...   (writes tools/occupied_shapes.json)
    python tools/build_occupied.py

Each is drawn hatched over the border map for the years of the occupation, with the occupying
state and the legal basis on its card. The border maps keep these lands with the state they
belong to under international law (Syria for the Golan, Ukraine for Crimea, and so on).
Western Sahara is marked as a non-self-governing territory, the UN's term, not as occupied.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LANGS = ('ar', 'en', 'fr', 'tr', 'fa', 'ur', 'es', 'de', 'id', 'ru')

# id, kind, start, end, wiki, names (LANGS order), descriptions (LANGS order)
AREAS = [
    ('west-bank', 'occupied', 1967, 2026, 'Israeli-occupied territories', (
        'الضفة الغربية والقدس الشرقية (محتلة)', 'West Bank and East Jerusalem (occupied)',
        'Cisjordanie et Jérusalem-Est (occupées)', 'Batı Şeria ve Doğu Kudüs (işgal altında)',
        'کرانه باختری و بیت‌المقدس شرقی (اشغالی)', 'مغربی کنارہ اور مشرقی یروشلم (مقبوضہ)',
        'Cisjordania y Jerusalén Este (ocupados)', 'Westjordanland und Ostjerusalem (besetzt)',
        'Tepi Barat dan Yerusalem Timur (diduduki)', 'Западный берег и Восточный Иерусалим (оккупированы)'), (
        'احتلتها إسرائيل في حرب حزيران/يونيو 1967، وهي في القانون الدولي أرض فلسطينية محتلة (قرارا مجلس الأمن 242 و2334). عدّ مجلس الأمن ضمّ القدس الشرقية باطلًا (القرار 478 لسنة 1980)، ورأت محكمة العدل الدولية سنة 2004 أن المستوطنات مخالفة للقانون الدولي، وسنة 2024 أن استمرار الوجود الإسرائيلي فيها غير مشروع.',
        'Occupied by Israel in the war of June 1967; under international law it is occupied Palestinian territory (Security Council resolutions 242 and 2334). The Council declared the annexation of East Jerusalem null and void (resolution 478, 1980). The International Court of Justice found the settlements contrary to international law in 2004, and Israel’s continued presence unlawful in 2024.',
        'Occupés par Israël lors de la guerre de juin 1967 ; en droit international, c’est un territoire palestinien occupé (résolutions 242 et 2334 du Conseil de sécurité). Le Conseil a déclaré nulle l’annexion de Jérusalem-Est (résolution 478, 1980). La Cour internationale de justice a jugé les colonies contraires au droit international en 2004, et la présence israélienne illicite en 2024.',
        'Haziran 1967 savaşında İsrail tarafından işgal edildi; uluslararası hukuka göre işgal altındaki Filistin toprağıdır (Güvenlik Konseyi’nin 242 ve 2334 sayılı kararları). Konsey, Doğu Kudüs’ün ilhakını hükümsüz saydı (478 sayılı karar, 1980). Uluslararası Adalet Divanı 2004’te yerleşimleri uluslararası hukuka aykırı, 2024’te İsrail’in varlığının sürmesini hukuka aykırı buldu.',
        'اسرائیل آن را در جنگ ژوئن ۱۹۶۷ اشغال کرد؛ در حقوق بین‌الملل سرزمین اشغالی فلسطینی است (قطعنامه‌های ۲۴۲ و ۲۳۳۴ شورای امنیت). شورا الحاق بیت‌المقدس شرقی را باطل اعلام کرد (قطعنامه ۴۷۸، ۱۹۸۰). دیوان بین‌المللی دادگستری در ۲۰۰۴ شهرک‌ها را خلاف حقوق بین‌الملل و در ۲۰۲۴ ادامه حضور اسرائیل را غیرقانونی دانست.',
        'اسرائیل نے جون 1967 کی جنگ میں اس پر قبضہ کیا؛ بین الاقوامی قانون میں یہ مقبوضہ فلسطینی علاقہ ہے (سلامتی کونسل کی قراردادیں 242 اور 2334)۔ کونسل نے مشرقی یروشلم کے الحاق کو کالعدم قرار دیا (قرارداد 478، 1980)۔ عالمی عدالت انصاف نے 2004 میں بستیوں کو بین الاقوامی قانون کے خلاف اور 2024 میں اسرائیل کی مسلسل موجودگی کو غیر قانونی قرار دیا۔',
        'Ocupados por Israel en la guerra de junio de 1967; según el derecho internacional es territorio palestino ocupado (resoluciones 242 y 2334 del Consejo de Seguridad). El Consejo declaró nula la anexión de Jerusalén Este (resolución 478, 1980). La Corte Internacional de Justicia consideró los asentamientos contrarios al derecho internacional en 2004, e ilícita la presencia israelí en 2024.',
        'Im Krieg vom Juni 1967 von Israel besetzt; völkerrechtlich besetztes palästinensisches Gebiet (Resolutionen 242 und 2334 des Sicherheitsrats). Der Rat erklärte die Annexion Ostjerusalems für nichtig (Resolution 478, 1980). Der Internationale Gerichtshof sah 2004 die Siedlungen als völkerrechtswidrig an und 2024 Israels fortdauernde Präsenz als rechtswidrig.',
        'Diduduki Israel dalam perang Juni 1967; menurut hukum internasional ini wilayah Palestina yang diduduki (resolusi Dewan Keamanan 242 dan 2334). Dewan menyatakan aneksasi Yerusalem Timur batal (resolusi 478, 1980). Mahkamah Internasional menilai permukiman melanggar hukum internasional pada 2004, dan kehadiran Israel yang berlanjut melanggar hukum pada 2024.',
        'Оккупированы Израилем в войне июня 1967 года; по международному праву это оккупированная палестинская территория (резолюции Совета Безопасности 242 и 2334). Совет объявил аннексию Восточного Иерусалима недействительной (резолюция 478, 1980). Международный суд в 2004 году признал поселения противоречащими международному праву, а в 2024 году — незаконным дальнейшее присутствие Израиля.')),
    ('gaza', 'occupied', 1967, 2026, 'Gaza Strip', (
        'قطاع غزة (محتل)', 'Gaza Strip (occupied)', 'Bande de Gaza (occupée)', 'Gazze Şeridi (işgal altında)',
        'نوار غزه (اشغالی)', 'غزہ کی پٹی (مقبوضہ)', 'Franja de Gaza (ocupada)', 'Gazastreifen (besetzt)',
        'Jalur Gaza (diduduki)', 'Сектор Газа (оккупирован)'), (
        'كان تحت الإدارة المصرية من 1948 إلى 1967، ثم احتلته إسرائيل. انسحب المستوطنون والجنود الإسرائيليون سنة 2005 لكن إسرائيل بقيت تتحكم في حدوده وأجوائه وبحره، ولذا تعدّه الأمم المتحدة أرضًا محتلة، ورأت محكمة العدل الدولية سنة 2024 أن واجبات دولة الاحتلال باقية بقدر سيطرتها الفعلية.',
        'Under Egyptian administration from 1948 to 1967, then occupied by Israel. Israeli settlers and troops left in 2005, but Israel kept control of its borders, airspace and sea, so the UN treats it as occupied; in 2024 the International Court of Justice held that Israel’s duties as occupying power continue as far as its effective control.',
        'Sous administration égyptienne de 1948 à 1967, puis occupée par Israël. Colons et soldats israéliens sont partis en 2005, mais Israël contrôle ses frontières, son espace aérien et sa mer ; l’ONU la tient donc pour occupée, et la Cour internationale de justice a jugé en 2024 que les devoirs de la puissance occupante subsistent à la mesure de son contrôle effectif.',
        '1948-1967 arasında Mısır yönetimindeydi, sonra İsrail tarafından işgal edildi. İsrailli yerleşimciler ve askerler 2005’te çekildi, ancak İsrail sınırlarını, hava sahasını ve denizini denetlemeyi sürdürdü; bu yüzden BM onu işgal altında sayar. Uluslararası Adalet Divanı 2024’te işgalci devletin yükümlülüklerinin fiilî denetimi ölçüsünde sürdüğüne hükmetti.',
        'از ۱۹۴۸ تا ۱۹۶۷ زیر اداره مصر بود و سپس اسرائیل آن را اشغال کرد. شهرک‌نشینان و سربازان اسرائیلی در ۲۰۰۵ بیرون رفتند، اما اسرائیل مرزها، آسمان و دریای آن را در دست نگه داشت؛ ازاین‌رو سازمان ملل آن را اشغالی می‌داند و دیوان بین‌المللی دادگستری در ۲۰۲۴ گفت تکالیف قدرت اشغالگر به اندازه کنترل مؤثرش باقی است.',
        '1948 سے 1967 تک مصری انتظام میں رہی، پھر اسرائیل نے قبضہ کیا۔ 2005 میں اسرائیلی آبادکار اور فوجی نکل گئے مگر اسرائیل نے اس کی سرحدوں، فضا اور سمندر پر کنٹرول رکھا، اس لیے اقوام متحدہ اسے مقبوضہ مانتی ہے؛ عالمی عدالت انصاف نے 2024 میں کہا کہ قابض طاقت کی ذمہ داریاں اس کے مؤثر کنٹرول کی حد تک باقی ہیں۔',
        'Bajo administración egipcia de 1948 a 1967, y luego ocupada por Israel. Colonos y soldados israelíes salieron en 2005, pero Israel siguió controlando sus fronteras, su espacio aéreo y su mar, por lo que la ONU la considera ocupada; en 2024 la Corte Internacional de Justicia sostuvo que los deberes de la potencia ocupante siguen en la medida de su control efectivo.',
        'Von 1948 bis 1967 unter ägyptischer Verwaltung, dann von Israel besetzt. Israelische Siedler und Soldaten zogen 2005 ab, doch Israel kontrolliert weiter Grenzen, Luftraum und Meer; die UN betrachten den Streifen daher als besetzt, und der Internationale Gerichtshof befand 2024, dass die Pflichten der Besatzungsmacht im Umfang ihrer tatsächlichen Kontrolle fortbestehen.',
        'Di bawah pemerintahan Mesir pada 1948–1967, lalu diduduki Israel. Pemukim dan tentara Israel keluar pada 2005, tetapi Israel tetap menguasai perbatasan, wilayah udara, dan lautnya, sehingga PBB menganggapnya wilayah pendudukan; pada 2024 Mahkamah Internasional menyatakan kewajiban kekuatan pendudukan tetap berlaku sejauh kendali efektifnya.',
        'С 1948 по 1967 год находился под управлением Египта, затем оккупирован Израилем. Израильские поселенцы и войска ушли в 2005 году, но Израиль сохранил контроль над границами, воздушным пространством и морем, поэтому ООН считает сектор оккупированным; в 2024 году Международный суд указал, что обязанности оккупирующей державы сохраняются в меру её фактического контроля.')),
    ('golan', 'occupied', 1967, 2026, 'Israeli-occupied territories', (
        'هضبة الجولان (محتلة)', 'Golan Heights (occupied)', 'Plateau du Golan (occupé)', 'Golan Tepeleri (işgal altında)',
        'بلندی‌های جولان (اشغالی)', 'جولان کی پہاڑیاں (مقبوضہ)', 'Altos del Golán (ocupados)', 'Golanhöhen (besetzt)',
        'Dataran Tinggi Golan (diduduki)', 'Голанские высоты (оккупированы)'), (
        'أرض سورية احتلتها إسرائيل في حرب 1967. ضمّتها إسرائيل سنة 1981، فعدّ مجلس الأمن الضمّ لاغيًا وباطلًا وبلا أثر قانوني دولي (القرار 497)، ولا تزال الأمم المتحدة تعدّها أرضًا سورية محتلة.',
        'Syrian land occupied by Israel in the 1967 war. Israel annexed it in 1981; the Security Council declared the annexation null and void and without international legal effect (resolution 497), and the UN still treats it as occupied Syrian territory.',
        'Territoire syrien occupé par Israël lors de la guerre de 1967. Israël l’a annexé en 1981 ; le Conseil de sécurité a déclaré l’annexion nulle et non avenue (résolution 497), et l’ONU le considère toujours comme un territoire syrien occupé.',
        '1967 savaşında İsrail’in işgal ettiği Suriye toprağı. İsrail 1981’de ilhak etti; Güvenlik Konseyi ilhakı hükümsüz ve uluslararası hukuki etkiden yoksun ilan etti (497 sayılı karar) ve BM onu hâlâ işgal altındaki Suriye toprağı sayar.',
        'سرزمینی سوری که اسرائیل در جنگ ۱۹۶۷ اشغال کرد. اسرائیل در ۱۹۸۱ آن را ضمیمه کرد؛ شورای امنیت این الحاق را باطل و بی‌اثر حقوقی بین‌المللی اعلام کرد (قطعنامه ۴۹۷) و سازمان ملل همچنان آن را سرزمین اشغالی سوریه می‌داند.',
        'شام کی سرزمین جس پر اسرائیل نے 1967 کی جنگ میں قبضہ کیا۔ اسرائیل نے 1981 میں اس کا الحاق کیا؛ سلامتی کونسل نے الحاق کو کالعدم اور بین الاقوامی قانونی اثر سے خالی قرار دیا (قرارداد 497)، اور اقوام متحدہ اسے اب بھی مقبوضہ شامی علاقہ مانتی ہے۔',
        'Tierra siria ocupada por Israel en la guerra de 1967. Israel la anexionó en 1981; el Consejo de Seguridad declaró la anexión nula y sin efecto jurídico internacional (resolución 497), y la ONU la sigue considerando territorio sirio ocupado.',
        'Syrisches Land, im Krieg von 1967 von Israel besetzt. Israel annektierte es 1981; der Sicherheitsrat erklärte die Annexion für nichtig und völkerrechtlich wirkungslos (Resolution 497), und die UN betrachten es weiter als besetztes syrisches Gebiet.',
        'Tanah Suriah yang diduduki Israel dalam perang 1967. Israel menganeksasinya pada 1981; Dewan Keamanan menyatakan aneksasi itu batal dan tanpa akibat hukum internasional (resolusi 497), dan PBB masih menganggapnya wilayah Suriah yang diduduki.',
        'Сирийская земля, оккупированная Израилем в войне 1967 года. Израиль аннексировал её в 1981 году; Совет Безопасности объявил аннексию недействительной и не имеющей международно-правовых последствий (резолюция 497), и ООН по-прежнему считает её оккупированной сирийской территорией.')),
    ('sinai', 'occupied', 1967, 1982, 'Israeli occupation of the Sinai Peninsula', (
        'سيناء (محتلة)', 'Sinai (occupied)', 'Sinaï (occupé)', 'Sina (işgal altında)', 'سینا (اشغالی)', 'سینا (مقبوضہ)',
        'Sinaí (ocupado)', 'Sinai (besetzt)', 'Sinai (diduduki)', 'Синай (оккупирован)'), (
        'أرض مصرية احتلتها إسرائيل في حرب 1967، وطالب القرار 242 بالانسحاب منها. عادت إلى مصر بمعاهدة السلام سنة 1979، واكتمل الانسحاب في 25 نيسان/أبريل 1982 (وعادت طابا بالتحكيم سنة 1989).',
        'Egyptian land occupied by Israel in the 1967 war; resolution 242 called for withdrawal. It returned to Egypt under the 1979 peace treaty, and the withdrawal was completed on 25 April 1982 (Taba followed by arbitration in 1989).',
        'Territoire égyptien occupé par Israël lors de la guerre de 1967 ; la résolution 242 demandait le retrait. Il est revenu à l’Égypte par le traité de paix de 1979, et le retrait s’est achevé le 25 avril 1982 (Taba a suivi par arbitrage en 1989).',
        '1967 savaşında İsrail’in işgal ettiği Mısır toprağı; 242 sayılı karar çekilme çağrısı yaptı. 1979 barış antlaşmasıyla Mısır’a döndü, çekilme 25 Nisan 1982’de tamamlandı (Taba 1989’da tahkimle döndü).',
        'سرزمینی مصری که اسرائیل در جنگ ۱۹۶۷ اشغال کرد؛ قطعنامه ۲۴۲ خواستار عقب‌نشینی شد. با پیمان صلح ۱۹۷۹ به مصر بازگشت و عقب‌نشینی در ۲۵ آوریل ۱۹۸۲ کامل شد (طابا در ۱۹۸۹ با داوری بازگشت).',
        'مصری سرزمین جس پر اسرائیل نے 1967 کی جنگ میں قبضہ کیا؛ قرارداد 242 نے انخلا کا مطالبہ کیا۔ 1979 کے امن معاہدے سے مصر کو واپس ملی اور انخلا 25 اپریل 1982 کو مکمل ہوا (طابا 1989 میں ثالثی سے واپس ملا)۔',
        'Tierra egipcia ocupada por Israel en la guerra de 1967; la resolución 242 pidió la retirada. Volvió a Egipto con el tratado de paz de 1979 y la retirada terminó el 25 de abril de 1982 (Taba siguió por arbitraje en 1989).',
        'Ägyptisches Land, im Krieg von 1967 von Israel besetzt; Resolution 242 forderte den Rückzug. Mit dem Friedensvertrag von 1979 kam es an Ägypten zurück, der Abzug endete am 25. April 1982 (Taba folgte 1989 durch ein Schiedsverfahren).',
        'Tanah Mesir yang diduduki Israel dalam perang 1967; resolusi 242 menyerukan penarikan. Kembali ke Mesir lewat perjanjian damai 1979, dan penarikan selesai pada 25 April 1982 (Taba menyusul lewat arbitrase pada 1989).',
        'Египетская земля, оккупированная Израилем в войне 1967 года; резолюция 242 потребовала отвода войск. Вернулась Египту по мирному договору 1979 года, отвод завершился 25 апреля 1982 года (Таба — по арбитражу в 1989 году).')),
    ('n-cyprus', 'occupied', 1974, 2026, 'Turkish invasion of Cyprus', (
        'شمال قبرص (محتل)', 'Northern Cyprus (occupied)', 'Nord de Chypre (occupé)', 'Kuzey Kıbrıs (işgal altında)',
        'قبرس شمالی (اشغالی)', 'شمالی قبرص (مقبوضہ)', 'Norte de Chipre (ocupado)', 'Nordzypern (besetzt)',
        'Siprus Utara (diduduki)', 'Северный Кипр (оккупирован)'), (
        'دخلته تركيا عسكريًا سنة 1974. عدّ مجلس الأمن إعلان «جمهورية شمال قبرص التركية» سنة 1983 باطلًا قانونًا (القرار 541)، ولا تعترف بها إلا تركيا، ورأت المحكمة الأوروبية لحقوق الإنسان أن تركيا مسؤولة عنه لسيطرتها الفعلية.',
        'Invaded by Turkey in 1974. The Security Council deemed the 1983 declaration of the “Turkish Republic of Northern Cyprus” legally invalid (resolution 541); only Turkey recognises it, and the European Court of Human Rights has held Turkey responsible through its effective control.',
        'Envahi par la Turquie en 1974. Le Conseil de sécurité a jugé juridiquement nulle la proclamation de la « République turque de Chypre du Nord » en 1983 (résolution 541) ; seule la Turquie la reconnaît, et la Cour européenne des droits de l’homme tient la Turquie pour responsable du fait de son contrôle effectif.',
        '1974’te Türkiye tarafından askerî müdahaleyle alındı. Güvenlik Konseyi 1983’te “Kuzey Kıbrıs Türk Cumhuriyeti” ilanını hukuken geçersiz saydı (541 sayılı karar); onu yalnızca Türkiye tanır ve Avrupa İnsan Hakları Mahkemesi fiilî denetimi nedeniyle Türkiye’yi sorumlu tuttu.',
        'ترکیه در ۱۹۷۴ به آن لشکر کشید. شورای امنیت اعلام «جمهوری ترک قبرس شمالی» در ۱۹۸۳ را از نظر حقوقی باطل دانست (قطعنامه ۵۴۱)؛ تنها ترکیه آن را به رسمیت می‌شناسد و دادگاه اروپایی حقوق بشر ترکیه را به سبب کنترل مؤثرش مسئول شمرده است.',
        'ترکی نے 1974 میں فوج کشی کی۔ سلامتی کونسل نے 1983 میں «ترک جمہوریہ شمالی قبرص» کے اعلان کو قانوناً باطل قرار دیا (قرارداد 541)؛ صرف ترکی اسے تسلیم کرتا ہے، اور یورپی عدالت برائے انسانی حقوق نے مؤثر کنٹرول کی بنا پر ترکی کو ذمہ دار ٹھہرایا۔',
        'Invadido por Turquía en 1974. El Consejo de Seguridad consideró jurídicamente nula la proclamación de la «República Turca del Norte de Chipre» en 1983 (resolución 541); solo Turquía la reconoce, y el Tribunal Europeo de Derechos Humanos ha responsabilizado a Turquía por su control efectivo.',
        '1974 von der Türkei besetzt. Der Sicherheitsrat erklärte die Ausrufung der „Türkischen Republik Nordzypern“ 1983 für rechtlich ungültig (Resolution 541); nur die Türkei erkennt sie an, und der Europäische Gerichtshof für Menschenrechte sieht die Türkei wegen ihrer tatsächlichen Kontrolle in der Verantwortung.',
        'Diinvasi Turki pada 1974. Dewan Keamanan menganggap proklamasi “Republik Turki Siprus Utara” pada 1983 tidak sah secara hukum (resolusi 541); hanya Turki yang mengakuinya, dan Mahkamah HAM Eropa menyatakan Turki bertanggung jawab karena kendali efektifnya.',
        'В 1974 году занят Турцией. Совет Безопасности признал провозглашение «Турецкой Республики Северного Кипра» в 1983 году юридически недействительным (резолюция 541); её признаёт только Турция, а Европейский суд по правам человека возложил ответственность на Турцию в силу её фактического контроля.')),
    ('crimea', 'occupied', 2014, 2026, 'Russian occupation of Crimea', (
        'القرم (محتلة)', 'Crimea (occupied)', 'Crimée (occupée)', 'Kırım (işgal altında)', 'کریمه (اشغالی)', 'کریمیا (مقبوضہ)',
        'Crimea (ocupada)', 'Krim (besetzt)', 'Krimea (diduduki)', 'Крым (оккупирован)'), (
        'أرض أوكرانية سيطرت عليها روسيا وضمّتها سنة 2014. أكدت الجمعية العامة للأمم المتحدة وحدة أراضي أوكرانيا وعدّت الاستفتاء بلا أثر قانوني (القرار 68/262)، وتسمّيها قراراتها اللاحقة أرضًا محتلة مؤقتًا.',
        'Ukrainian land seized and annexed by Russia in 2014. The UN General Assembly affirmed Ukraine’s territorial integrity and held the referendum to have no validity (resolution 68/262); its later resolutions call Crimea temporarily occupied.',
        'Terre ukrainienne saisie et annexée par la Russie en 2014. L’Assemblée générale de l’ONU a affirmé l’intégrité territoriale de l’Ukraine et jugé le référendum sans validité (résolution 68/262) ; ses résolutions suivantes qualifient la Crimée de temporairement occupée.',
        '2014’te Rusya’nın ele geçirip ilhak ettiği Ukrayna toprağı. BM Genel Kurulu Ukrayna’nın toprak bütünlüğünü teyit etti ve referandumu geçersiz saydı (68/262 sayılı karar); sonraki kararları Kırım’ı geçici işgal altında sayar.',
        'سرزمین اوکراین که روسیه در ۲۰۱۴ گرفت و ضمیمه کرد. مجمع عمومی سازمان ملل تمامیت ارضی اوکراین را تأیید کرد و همه‌پرسی را بی‌اعتبار دانست (قطعنامه ۶۸/۲۶۲)؛ قطعنامه‌های بعدی آن کریمه را موقتاً اشغالی می‌نامند.',
        'یوکرین کی سرزمین جس پر روس نے 2014 میں قبضہ کر کے الحاق کیا۔ اقوام متحدہ کی جنرل اسمبلی نے یوکرین کی علاقائی سالمیت کی تصدیق کی اور ریفرنڈم کو بے اعتبار ٹھہرایا (قرارداد 68/262)؛ بعد کی قراردادیں کریمیا کو عارضی طور پر مقبوضہ کہتی ہیں۔',
        'Tierra ucraniana tomada y anexionada por Rusia en 2014. La Asamblea General de la ONU afirmó la integridad territorial de Ucrania y negó validez al referéndum (resolución 68/262); sus resoluciones posteriores llaman a Crimea temporalmente ocupada.',
        'Ukrainisches Land, 2014 von Russland besetzt und annektiert. Die UN-Generalversammlung bekräftigte die territoriale Unversehrtheit der Ukraine und sprach dem Referendum die Gültigkeit ab (Resolution 68/262); spätere Resolutionen nennen die Krim vorübergehend besetzt.',
        'Tanah Ukraina yang direbut dan dianeksasi Rusia pada 2014. Majelis Umum PBB menegaskan keutuhan wilayah Ukraina dan menyatakan referendum tidak sah (resolusi 68/262); resolusi berikutnya menyebut Krimea diduduki sementara.',
        'Украинская земля, захваченная и аннексированная Россией в 2014 году. Генеральная Ассамблея ООН подтвердила территориальную целостность Украины и признала референдум недействительным (резолюция 68/262); последующие резолюции называют Крым временно оккупированным.')),
    ('donbas', 'occupied', 2014, 2026, 'Russian-occupied territories of Ukraine', (
        'أجزاء من دونيتسك ولوهانسك (محتلة)', 'Parts of Donetsk and Luhansk (occupied)', 'Parties de Donetsk et Louhansk (occupées)',
        'Donetsk ve Luhansk’ın bir kısmı (işgal altında)', 'بخش‌هایی از دونتسک و لوهانسک (اشغالی)', 'دونیتسک اور لوہانسک کے حصے (مقبوضہ)',
        'Partes de Donetsk y Lugansk (ocupadas)', 'Teile von Donezk und Luhansk (besetzt)', 'Sebagian Donetsk dan Luhansk (diduduki)',
        'Части Донецкой и Луганской областей (оккупированы)'), (
        'تسيطر عليها منذ 2014 قوات تدعمها روسيا. ومنذ الغزو الشامل سنة 2022 تحتل روسيا مساحات أوسع بكثير من مناطق دونيتسك ولوهانسك وزابوريجيا وخيرسون، لا تظهر هنا لأن خط الجبهة يتغير، وقد عدّت الجمعية العامة محاولة ضمّها باطلة (القرار د إ-11/4 لسنة 2022).',
        'Held by Russian-backed forces since 2014. Since the full-scale invasion of 2022 Russia has occupied far more of the Donetsk, Luhansk, Zaporizhzhia and Kherson regions, not drawn here because the front line keeps moving; the General Assembly declared the attempted annexation invalid (resolution ES-11/4, 2022).',
        'Tenues depuis 2014 par des forces soutenues par la Russie. Depuis l’invasion de 2022, la Russie occupe bien davantage des régions de Donetsk, Louhansk, Zaporijjia et Kherson, non dessinées ici car la ligne de front bouge ; l’Assemblée générale a déclaré nulle la tentative d’annexion (résolution ES-11/4, 2022).',
        '2014’ten beri Rusya destekli güçlerin elinde. 2022’deki topyekûn işgalden bu yana Rusya, Donetsk, Luhansk, Zaporijya ve Herson bölgelerinin çok daha büyük kısmını işgal ediyor; cephe hattı değiştiği için burada çizilmedi. Genel Kurul ilhak girişimini geçersiz ilan etti (ES-11/4 sayılı karar, 2022).',
        'از ۲۰۱۴ در دست نیروهای مورد حمایت روسیه است. از تهاجم گسترده ۲۰۲۲ روسیه بخش‌های بسیار بیشتری از دونتسک، لوهانسک، زاپوریژیا و خرسون را اشغال کرده که چون خط جبهه جابه‌جا می‌شود اینجا کشیده نشده است؛ مجمع عمومی تلاش برای الحاق را باطل اعلام کرد (قطعنامه ES-11/4، ۲۰۲۲).',
        '2014 سے روس کی حمایت یافتہ فورسز کے قبضے میں۔ 2022 کے بھرپور حملے کے بعد سے روس دونیتسک، لوہانسک، زاپوریژیا اور خیرسون کے کہیں بڑے حصوں پر قابض ہے، جو یہاں نہیں دکھائے گئے کیونکہ محاذ بدلتا رہتا ہے؛ جنرل اسمبلی نے الحاق کی کوشش کو کالعدم قرار دیا (قرارداد ES-11/4، 2022)۔',
        'En manos de fuerzas apoyadas por Rusia desde 2014. Desde la invasión a gran escala de 2022, Rusia ocupa mucho más de las regiones de Donetsk, Lugansk, Zaporiyia y Jersón, no dibujadas aquí porque el frente cambia; la Asamblea General declaró inválido el intento de anexión (resolución ES-11/4, 2022).',
        'Seit 2014 in der Hand von Russland unterstützter Kräfte. Seit dem Großangriff 2022 hält Russland weit größere Teile der Regionen Donezk, Luhansk, Saporischschja und Cherson besetzt, hier nicht gezeichnet, weil sich die Front verschiebt; die Generalversammlung erklärte die versuchte Annexion für ungültig (Resolution ES-11/4, 2022).',
        'Dikuasai pasukan dukungan Rusia sejak 2014. Sejak invasi besar-besaran 2022 Rusia menduduki jauh lebih banyak wilayah Donetsk, Luhansk, Zaporizhzhia, dan Kherson, yang tidak digambar di sini karena garis depan terus bergeser; Majelis Umum menyatakan upaya aneksasi itu tidak sah (resolusi ES-11/4, 2022).',
        'С 2014 года под контролем сил, поддерживаемых Россией. После полномасштабного вторжения 2022 года Россия оккупирует гораздо большие части Донецкой, Луганской, Запорожской и Херсонской областей; они здесь не показаны, потому что линия фронта меняется. Генеральная Ассамблея признала попытку аннексии недействительной (резолюция ES-11/4, 2022).')),
    ('abkhazia', 'occupied', 2008, 2026, 'Russian-occupied territories in Georgia', (
        'أبخازيا (محتلة)', 'Abkhazia (occupied)', 'Abkhazie (occupée)', 'Abhazya (işgal altında)', 'آبخازیا (اشغالی)', 'ابخازیا (مقبوضہ)',
        'Abjasia (ocupada)', 'Abchasien (besetzt)', 'Abkhazia (diduduki)', 'Абхазия (оккупирована)'), (
        'إقليم جورجي انفصل في حرب 1992–1993. بعد حرب 2008 اعترفت به روسيا وأبقت فيه قواتها، وتعدّه جورجيا والاتحاد الأوروبي ومعظم الدول أرضًا جورجية تحتلها روسيا، ورأت المحكمة الأوروبية لحقوق الإنسان سنة 2021 أن لروسيا سيطرة فعلية عليه.',
        'A Georgian region that broke away in the war of 1992–93. After the 2008 war Russia recognised it and kept troops there; Georgia, the EU and most states regard it as Georgian land occupied by Russia, and in 2021 the European Court of Human Rights found that Russia has effective control.',
        'Région géorgienne séparée lors de la guerre de 1992-1993. Après la guerre de 2008, la Russie l’a reconnue et y maintient des troupes ; la Géorgie, l’UE et la plupart des États la considèrent comme une terre géorgienne occupée par la Russie, et la Cour européenne des droits de l’homme a constaté en 2021 le contrôle effectif russe.',
        '1992-93 savaşında ayrılan bir Gürcistan bölgesi. 2008 savaşından sonra Rusya onu tanıdı ve orada asker tutuyor; Gürcistan, AB ve devletlerin çoğu onu Rusya’nın işgal ettiği Gürcü toprağı sayar, Avrupa İnsan Hakları Mahkemesi de 2021’de Rusya’nın fiilî denetimini tespit etti.',
        'منطقه‌ای گرجی که در جنگ ۱۹۹۲–۹۳ جدا شد. پس از جنگ ۲۰۰۸ روسیه آن را به رسمیت شناخت و نیروهایش را آنجا نگه داشت؛ گرجستان، اتحادیه اروپا و بیشتر کشورها آن را سرزمین گرجی اشغال‌شده به دست روسیه می‌دانند و دادگاه اروپایی حقوق بشر در ۲۰۲۱ کنترل مؤثر روسیه را تأیید کرد.',
        'جارجیا کا علاقہ جو 1992–93 کی جنگ میں الگ ہوا۔ 2008 کی جنگ کے بعد روس نے اسے تسلیم کیا اور وہاں فوج رکھی؛ جارجیا، یورپی یونین اور اکثر ممالک اسے روس کے قبضے میں جارجیائی زمین مانتے ہیں، اور یورپی عدالت برائے انسانی حقوق نے 2021 میں روس کا مؤثر کنٹرول تسلیم کیا۔',
        'Región georgiana que se separó en la guerra de 1992-1993. Tras la guerra de 2008 Rusia la reconoció y mantiene tropas allí; Georgia, la UE y la mayoría de los Estados la consideran tierra georgiana ocupada por Rusia, y en 2021 el Tribunal Europeo de Derechos Humanos constató el control efectivo ruso.',
        'Georgische Region, die sich im Krieg 1992–93 abspaltete. Nach dem Krieg 2008 erkannte Russland sie an und hält dort Truppen; Georgien, die EU und die meisten Staaten sehen sie als von Russland besetztes georgisches Land, und der Europäische Gerichtshof für Menschenrechte stellte 2021 Russlands tatsächliche Kontrolle fest.',
        'Wilayah Georgia yang memisahkan diri dalam perang 1992–93. Setelah perang 2008 Rusia mengakuinya dan menempatkan pasukan di sana; Georgia, Uni Eropa, dan sebagian besar negara menganggapnya tanah Georgia yang diduduki Rusia, dan pada 2021 Mahkamah HAM Eropa menyatakan Rusia memegang kendali efektif.',
        'Грузинский регион, отделившийся в войне 1992–1993 годов. После войны 2008 года Россия признала его и держит там войска; Грузия, ЕС и большинство государств считают его грузинской землёй, оккупированной Россией, а Европейский суд по правам человека в 2021 году установил фактический контроль России.')),
    ('south-ossetia', 'occupied', 2008, 2026, 'Russian-occupied territories in Georgia', (
        'أوسيتيا الجنوبية (محتلة)', 'South Ossetia (occupied)', 'Ossétie du Sud (occupée)', 'Güney Osetya (işgal altında)',
        'اوستیای جنوبی (اشغالی)', 'جنوبی اوسیتیا (مقبوضہ)', 'Osetia del Sur (ocupada)', 'Südossetien (besetzt)',
        'Ossetia Selatan (diduduki)', 'Южная Осетия (оккупирована)'), (
        'إقليم جورجي انفصل في حرب 1991–1992. بعد حرب آب/أغسطس 2008 اعترفت به روسيا وأبقت فيه قواتها، وتعدّه جورجيا والاتحاد الأوروبي ومعظم الدول أرضًا جورجية تحتلها روسيا.',
        'A Georgian region that broke away in the war of 1991–92. After the August 2008 war Russia recognised it and kept troops there; Georgia, the EU and most states regard it as Georgian land occupied by Russia.',
        'Région géorgienne séparée lors de la guerre de 1991-1992. Après la guerre d’août 2008, la Russie l’a reconnue et y maintient des troupes ; la Géorgie, l’UE et la plupart des États la considèrent comme une terre géorgienne occupée par la Russie.',
        '1991-92 savaşında ayrılan bir Gürcistan bölgesi. Ağustos 2008 savaşından sonra Rusya onu tanıdı ve orada asker tutuyor; Gürcistan, AB ve devletlerin çoğu onu Rusya’nın işgal ettiği Gürcü toprağı sayar.',
        'منطقه‌ای گرجی که در جنگ ۱۹۹۱–۹۲ جدا شد. پس از جنگ اوت ۲۰۰۸ روسیه آن را به رسمیت شناخت و نیروهایش را آنجا نگه داشت؛ گرجستان، اتحادیه اروپا و بیشتر کشورها آن را سرزمین گرجی اشغال‌شده به دست روسیه می‌دانند.',
        'جارجیا کا علاقہ جو 1991–92 کی جنگ میں الگ ہوا۔ اگست 2008 کی جنگ کے بعد روس نے اسے تسلیم کیا اور وہاں فوج رکھی؛ جارجیا، یورپی یونین اور اکثر ممالک اسے روس کے قبضے میں جارجیائی زمین مانتے ہیں۔',
        'Región georgiana que se separó en la guerra de 1991-1992. Tras la guerra de agosto de 2008 Rusia la reconoció y mantiene tropas allí; Georgia, la UE y la mayoría de los Estados la consideran tierra georgiana ocupada por Rusia.',
        'Georgische Region, die sich im Krieg 1991–92 abspaltete. Nach dem Augustkrieg 2008 erkannte Russland sie an und hält dort Truppen; Georgien, die EU und die meisten Staaten sehen sie als von Russland besetztes georgisches Land.',
        'Wilayah Georgia yang memisahkan diri dalam perang 1991–92. Setelah perang Agustus 2008 Rusia mengakuinya dan menempatkan pasukan di sana; Georgia, Uni Eropa, dan sebagian besar negara menganggapnya tanah Georgia yang diduduki Rusia.',
        'Грузинский регион, отделившийся в войне 1991–1992 годов. После августовской войны 2008 года Россия признала его и держит там войска; Грузия, ЕС и большинство государств считают его грузинской землёй, оккупированной Россией.')),
    ('w-sahara', 'nsgt', 1976, 2026, 'Western Sahara', (
        'الصحراء الغربية (إقليم غير متمتع بالحكم الذاتي)', 'Western Sahara (non-self-governing territory)',
        'Sahara occidental (territoire non autonome)', 'Batı Sahra (özerk olmayan ülke)', 'صحرای غربی (سرزمین غیرخودمختار)',
        'مغربی صحارا (غیر خود مختار علاقہ)', 'Sáhara Occidental (territorio no autónomo)', 'Westsahara (Hoheitsgebiet ohne Selbstregierung)',
        'Sahara Barat (wilayah tanpa pemerintahan sendiri)', 'Западная Сахара (несамоуправляющаяся территория)'), (
        'مدرجة في قائمة الأمم المتحدة للأقاليم غير المتمتعة بالحكم الذاتي منذ 1963، ورأت محكمة العدل الدولية سنة 1975 أنه لا رابطة سيادة بينها وبين المغرب أو موريتانيا. بعد خروج إسبانيا سنة 1976 سيطر المغرب على معظمها، وتسيطر جبهة البوليساريو على ما وراء الجدار الرملي، ولم يُجرَ استفتاء تقرير المصير الموعود سنة 1991، وفي 2025 دعا مجلس الأمن إلى مفاوضات على أساس مقترح الحكم الذاتي المغربي.',
        'On the UN list of non-self-governing territories since 1963; in 1975 the International Court of Justice found no tie of sovereignty with Morocco or Mauritania. After Spain left in 1976 Morocco took most of it and the Polisario Front holds the land beyond the sand wall. The self-determination referendum promised in 1991 has not been held; in 2025 the Security Council called for talks based on Morocco’s autonomy proposal.',
        'Sur la liste onusienne des territoires non autonomes depuis 1963 ; en 1975, la Cour internationale de justice n’a trouvé aucun lien de souveraineté avec le Maroc ou la Mauritanie. Après le départ de l’Espagne en 1976, le Maroc en a pris la majeure partie et le Front Polisario tient les terres au-delà du mur de sable. Le référendum promis en 1991 n’a pas eu lieu ; en 2025, le Conseil de sécurité a appelé à négocier sur la base du plan d’autonomie marocain.',
        '1963’ten beri BM’nin özerk olmayan ülkeler listesinde; Uluslararası Adalet Divanı 1975’te Fas veya Moritanya ile egemenlik bağı bulmadı. İspanya 1976’da çekildikten sonra Fas büyük kısmını aldı, Polisario Cephesi kum duvarının ötesini tutuyor. 1991’de vaat edilen halk oylaması yapılmadı; Güvenlik Konseyi 2025’te Fas’ın özerklik önerisi temelinde müzakere çağrısı yaptı.',
        'از ۱۹۶۳ در فهرست سرزمین‌های غیرخودمختار سازمان ملل است؛ دیوان بین‌المللی دادگستری در ۱۹۷۵ هیچ پیوند حاکمیتی با مراکش یا موریتانی نیافت. پس از رفتن اسپانیا در ۱۹۷۶ مراکش بیشتر آن را گرفت و جبهه پولیساریو سرزمین آن سوی دیوار شنی را در دست دارد. همه‌پرسی وعده‌داده‌شده در ۱۹۹۱ برگزار نشده و شورای امنیت در ۲۰۲۵ خواستار مذاکره بر پایه طرح خودمختاری مراکش شد.',
        '1963 سے اقوام متحدہ کی غیر خود مختار علاقوں کی فہرست میں ہے؛ عالمی عدالت انصاف نے 1975 میں مراکش یا موریتانیہ سے کوئی خودمختاری کا رشتہ نہیں پایا۔ 1976 میں اسپین کے نکلنے کے بعد مراکش نے اس کا بیشتر حصہ لے لیا اور پولیساریو محاذ ریت کی دیوار کے پار کے علاقے پر قابض ہے۔ 1991 میں وعدہ کیا گیا ریفرنڈم نہیں ہوا؛ 2025 میں سلامتی کونسل نے مراکش کی خود مختاری تجویز کی بنیاد پر مذاکرات کا مطالبہ کیا۔',
        'En la lista de territorios no autónomos de la ONU desde 1963; en 1975 la Corte Internacional de Justicia no halló vínculo de soberanía con Marruecos ni Mauritania. Tras la salida de España en 1976 Marruecos tomó la mayor parte y el Frente Polisario controla las tierras más allá del muro de arena. El referéndum prometido en 1991 no se ha celebrado; en 2025 el Consejo de Seguridad pidió negociar sobre la base de la propuesta de autonomía marroquí.',
        'Seit 1963 auf der UN-Liste der Hoheitsgebiete ohne Selbstregierung; 1975 fand der Internationale Gerichtshof keine Souveränitätsbindung an Marokko oder Mauretanien. Nach dem Abzug Spaniens 1976 nahm Marokko den größten Teil, die Polisario hält das Land jenseits des Sandwalls. Das 1991 versprochene Referendum fand nie statt; 2025 rief der Sicherheitsrat zu Verhandlungen auf Grundlage des marokkanischen Autonomieplans auf.',
        'Masuk daftar PBB wilayah tanpa pemerintahan sendiri sejak 1963; pada 1975 Mahkamah Internasional tidak menemukan ikatan kedaulatan dengan Maroko atau Mauritania. Setelah Spanyol pergi pada 1976, Maroko menguasai sebagian besarnya dan Front Polisario memegang wilayah di balik tembok pasir. Referendum yang dijanjikan pada 1991 belum diadakan; pada 2025 Dewan Keamanan menyerukan perundingan berdasarkan usulan otonomi Maroko.',
        'С 1963 года в списке несамоуправляющихся территорий ООН; в 1975 году Международный суд не нашёл уз суверенитета с Марокко или Мавританией. После ухода Испании в 1976 году Марокко заняло большую часть, а Фронт ПОЛИСАРИО удерживает земли за песчаным валом. Обещанный в 1991 году референдум не проведён; в 2025 году Совет Безопасности призвал к переговорам на основе марокканского плана автономии.')),
    ('kuwait', 'occupied', 1990, 1991, 'Iraqi occupation of Kuwait', (
        'الكويت (تحت الاحتلال العراقي)', 'Kuwait (occupied by Iraq)', 'Koweït (occupé par l’Irak)', 'Kuveyt (Irak işgalinde)',
        'کویت (در اشغال عراق)', 'کویت (عراقی قبضے میں)', 'Kuwait (ocupado por Irak)', 'Kuwait (von Irak besetzt)',
        'Kuwait (diduduki Irak)', 'Кувейт (оккупирован Ираком)'), (
        'غزاه العراق في 2 آب/أغسطس 1990، فعدّ مجلس الأمن ضمّه لاغيًا وباطلًا (القرار 662)، ثم أذن باستعمال القوة (القرار 678)، وحُرّر في شباط/فبراير 1991.',
        'Invaded by Iraq on 2 August 1990; the Security Council declared the annexation null and void (resolution 662) and then authorised the use of force (resolution 678). Kuwait was liberated in February 1991.',
        'Envahi par l’Irak le 2 août 1990 ; le Conseil de sécurité a déclaré l’annexion nulle et non avenue (résolution 662), puis autorisé le recours à la force (résolution 678). Le Koweït fut libéré en février 1991.',
        '2 Ağustos 1990’da Irak tarafından işgal edildi; Güvenlik Konseyi ilhakı hükümsüz ilan etti (662 sayılı karar), sonra güç kullanımına izin verdi (678 sayılı karar). Kuveyt Şubat 1991’de kurtarıldı.',
        'عراق در ۲ اوت ۱۹۹۰ به آن حمله کرد؛ شورای امنیت الحاق را باطل اعلام کرد (قطعنامه ۶۶۲) و سپس اجازه کاربرد زور داد (قطعنامه ۶۷۸). کویت در فوریه ۱۹۹۱ آزاد شد.',
        'عراق نے 2 اگست 1990 کو حملہ کیا؛ سلامتی کونسل نے الحاق کو کالعدم قرار دیا (قرارداد 662) اور پھر طاقت کے استعمال کی اجازت دی (قرارداد 678)۔ کویت فروری 1991 میں آزاد ہوا۔',
        'Invadido por Irak el 2 de agosto de 1990; el Consejo de Seguridad declaró nula la anexión (resolución 662) y luego autorizó el uso de la fuerza (resolución 678). Kuwait fue liberado en febrero de 1991.',
        'Am 2. August 1990 vom Irak überfallen; der Sicherheitsrat erklärte die Annexion für nichtig (Resolution 662) und ermächtigte dann zur Gewaltanwendung (Resolution 678). Kuwait wurde im Februar 1991 befreit.',
        'Diinvasi Irak pada 2 Agustus 1990; Dewan Keamanan menyatakan aneksasi batal (resolusi 662) lalu mengizinkan penggunaan kekuatan (resolusi 678). Kuwait dibebaskan pada Februari 1991.',
        'Захвачен Ираком 2 августа 1990 года; Совет Безопасности объявил аннексию недействительной (резолюция 662), а затем разрешил применение силы (резолюция 678). Кувейт освобождён в феврале 1991 года.')),
    ('e-timor', 'occupied', 1975, 1999, 'Indonesian occupation of East Timor', (
        'تيمور الشرقية (تحت الاحتلال الإندونيسي)', 'East Timor (occupied by Indonesia)', 'Timor oriental (occupé par l’Indonésie)',
        'Doğu Timor (Endonezya işgalinde)', 'تیمور شرقی (در اشغال اندونزی)', 'مشرقی تیمور (انڈونیشیائی قبضے میں)',
        'Timor Oriental (ocupado por Indonesia)', 'Osttimor (von Indonesien besetzt)', 'Timor Timur (diduduki Indonesia)',
        'Восточный Тимор (оккупирован Индонезией)'), (
        'غزته إندونيسيا في كانون الأول/ديسمبر 1975 بعد خروج البرتغال، فطالبها مجلس الأمن بالانسحاب (القراران 384 و389)، ولم تعترف الأمم المتحدة بضمّه. صوّت أهله للاستقلال سنة 1999، فأدارته الأمم المتحدة حتى استقلاله سنة 2002.',
        'Invaded by Indonesia in December 1975 after Portugal left; the Security Council called for withdrawal (resolutions 384 and 389) and the UN never recognised the annexation. Its people voted for independence in 1999; the UN ran it until independence in 2002.',
        'Envahi par l’Indonésie en décembre 1975 après le départ du Portugal ; le Conseil de sécurité a exigé le retrait (résolutions 384 et 389) et l’ONU n’a jamais reconnu l’annexion. La population a voté l’indépendance en 1999 ; l’ONU l’a administré jusqu’à l’indépendance en 2002.',
        'Portekiz çekildikten sonra Aralık 1975’te Endonezya tarafından işgal edildi; Güvenlik Konseyi çekilme çağrısı yaptı (384 ve 389 sayılı kararlar) ve BM ilhakı hiç tanımadı. Halkı 1999’da bağımsızlık için oy verdi; BM onu 2002’deki bağımsızlığa kadar yönetti.',
        'پس از رفتن پرتغال، اندونزی در دسامبر ۱۹۷۵ به آن حمله کرد؛ شورای امنیت خواستار عقب‌نشینی شد (قطعنامه‌های ۳۸۴ و ۳۸۹) و سازمان ملل هرگز الحاق را نپذیرفت. مردمش در ۱۹۹۹ به استقلال رأی دادند و سازمان ملل تا استقلال در ۲۰۰۲ آن را اداره کرد.',
        'پرتگال کے نکلنے کے بعد دسمبر 1975 میں انڈونیشیا نے حملہ کیا؛ سلامتی کونسل نے انخلا کا مطالبہ کیا (قراردادیں 384 اور 389) اور اقوام متحدہ نے الحاق کبھی تسلیم نہیں کیا۔ عوام نے 1999 میں آزادی کے حق میں ووٹ دیا؛ اقوام متحدہ نے 2002 میں آزادی تک انتظام سنبھالا۔',
        'Invadido por Indonesia en diciembre de 1975 tras la salida de Portugal; el Consejo de Seguridad pidió la retirada (resoluciones 384 y 389) y la ONU nunca reconoció la anexión. Su pueblo votó por la independencia en 1999; la ONU lo administró hasta la independencia en 2002.',
        'Im Dezember 1975 nach dem Abzug Portugals von Indonesien besetzt; der Sicherheitsrat forderte den Rückzug (Resolutionen 384 und 389), die UN erkannten die Annexion nie an. Die Bevölkerung stimmte 1999 für die Unabhängigkeit; die UN verwalteten das Land bis zur Unabhängigkeit 2002.',
        'Diinvasi Indonesia pada Desember 1975 setelah Portugal pergi; Dewan Keamanan menyerukan penarikan (resolusi 384 dan 389) dan PBB tidak pernah mengakui aneksasi. Rakyatnya memilih merdeka pada 1999; PBB memerintahnya hingga merdeka pada 2002.',
        'Захвачен Индонезией в декабре 1975 года после ухода Португалии; Совет Безопасности потребовал вывода войск (резолюции 384 и 389), и ООН так и не признала аннексию. Народ проголосовал за независимость в 1999 году; ООН управляла территорией до независимости в 2002 году.')),
    ('namibia', 'occupied', 1966, 1989, 'South African occupation of Namibia', (
        'ناميبيا (تحت الاحتلال الجنوب أفريقي)', 'Namibia (occupied by South Africa)', 'Namibie (occupée par l’Afrique du Sud)',
        'Namibya (Güney Afrika işgalinde)', 'نامیبیا (در اشغال آفریقای جنوبی)', 'نمیبیا (جنوبی افریقی قبضے میں)',
        'Namibia (ocupada por Sudáfrica)', 'Namibia (von Südafrika besetzt)', 'Namibia (diduduki Afrika Selatan)',
        'Намибия (оккупирована ЮАР)'), (
        'أنهت الجمعية العامة انتداب جنوب أفريقيا على جنوب غرب أفريقيا سنة 1966 (القرار 2145)، ورأت محكمة العدل الدولية سنة 1971 أن بقاءها فيه غير مشروع وأن عليها الانسحاب. استقلت ناميبيا في 21 آذار/مارس 1990.',
        'The General Assembly ended South Africa’s mandate over South West Africa in 1966 (resolution 2145), and in 1971 the International Court of Justice found its continued presence illegal and ordered it to withdraw. Namibia became independent on 21 March 1990.',
        'L’Assemblée générale a mis fin au mandat sud-africain sur le Sud-Ouest africain en 1966 (résolution 2145), et en 1971 la Cour internationale de justice a jugé sa présence illégale et exigé son retrait. La Namibie est devenue indépendante le 21 mars 1990.',
        'Genel Kurul 1966’da Güney Afrika’nın Güneybatı Afrika üzerindeki mandasını sona erdirdi (2145 sayılı karar); Uluslararası Adalet Divanı 1971’de varlığının yasa dışı olduğuna ve çekilmesi gerektiğine hükmetti. Namibya 21 Mart 1990’da bağımsız oldu.',
        'مجمع عمومی در ۱۹۶۶ قیمومت آفریقای جنوبی بر جنوب غرب آفریقا را پایان داد (قطعنامه ۲۱۴۵) و دیوان بین‌المللی دادگستری در ۱۹۷۱ حضور ادامه‌دار آن را غیرقانونی دانست و خواستار عقب‌نشینی شد. نامیبیا در ۲۱ مارس ۱۹۹۰ مستقل شد.',
        'جنرل اسمبلی نے 1966 میں جنوب مغربی افریقہ پر جنوبی افریقہ کا انتداب ختم کیا (قرارداد 2145)، اور عالمی عدالت انصاف نے 1971 میں اس کی موجودگی کو غیر قانونی قرار دے کر انخلا کا حکم دیا۔ نمیبیا 21 مارچ 1990 کو آزاد ہوا۔',
        'La Asamblea General puso fin al mandato sudafricano sobre el África del Sudoeste en 1966 (resolución 2145), y en 1971 la Corte Internacional de Justicia declaró ilegal su presencia y exigió su retirada. Namibia se independizó el 21 de marzo de 1990.',
        'Die Generalversammlung beendete 1966 Südafrikas Mandat über Südwestafrika (Resolution 2145), und 1971 erklärte der Internationale Gerichtshof die fortdauernde Präsenz für rechtswidrig und forderte den Abzug. Namibia wurde am 21. März 1990 unabhängig.',
        'Majelis Umum mengakhiri mandat Afrika Selatan atas Afrika Barat Daya pada 1966 (resolusi 2145), dan pada 1971 Mahkamah Internasional menyatakan kehadirannya ilegal dan memerintahkan penarikan. Namibia merdeka pada 21 Maret 1990.',
        'Генеральная Ассамблея прекратила мандат ЮАР на Юго-Западную Африку в 1966 году (резолюция 2145), а в 1971 году Международный суд признал её дальнейшее присутствие незаконным и потребовал ухода. Намибия стала независимой 21 марта 1990 года.')),
]


def main():
    shapes = json.loads((ROOT / 'tools' / 'occupied_shapes.json').read_text(encoding='utf-8'))
    path = ROOT / 'data' / 'places.json'
    places = json.loads(path.read_text(encoding='utf-8'))
    ids = {a[0] for a in AREAS}
    regions = [r for r in places['regions'] if r['id'] not in ids]
    for rid, kind, start, end, wiki, names, descs in AREAS:
        parts = shapes[rid]
        regions.append({
            'id': rid, 'kind': kind, 'start': start, 'end': end, 'wiki': wiki,
            'name': dict(zip(LANGS, names)), 'desc': dict(zip(LANGS, descs)),
            'shapes': [{'start': start, 'end': end, 'label': parts[0]['label'], 'rings': [p['ring'] for p in parts]}],
        })
    places['regions'] = regions
    text = json.dumps(places, ensure_ascii=False, indent=1)
    path.write_text(text, encoding='utf-8')
    print(len(AREAS), 'occupied areas;', len(regions), 'regions')


if __name__ == '__main__':
    main()
