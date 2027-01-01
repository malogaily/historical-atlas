# Atlas through Time · أطلس عبر الزمن

An interactive world map through time. Drag the timeline and the borders of
civilizations, kingdoms and countries change, along with the major people and
events of each era. The timeline shows Gregorian years, and
one other calendar if you add it. The interface is in Arabic (RTL),
English, French, Spanish, German, Turkish, Persian, Urdu, Indonesian and Russian. A first visit opens
in English, whatever the browser's language; the choice made in the header is remembered.

It has 1487 people and events (1032 people, 455 events, up to 2025; 202 of the people are women) from every continent (Oceania and the Pacific too: Lapita and Polynesian voyagers, Nan Madol,
the moai, Waitangi, Kamehameha, the Mabo case), a search box for people,
events and states in any period (press `/` to jump to it), a map key, and side-panel filters whose
“More layers” button shows or hides each kind of entry and layer. A first visit starts with fewer
layers on and an invitation to a guided tour.

- **People on the map:** a person appears from about the age of 20 (or halfway through a shorter
  life), not from birth. Zoomed out, portraits that would touch share one marker with their number;
  a click zooms in until they stand apart.
- **Cities and routes:** 162 major cities and ports and 19 routes, each shown only in the years it
  existed. The routes are trade routes (the Silk Road, the incense route, trans-Saharan routes, the
  Volga route, the Royal Road) and Hajj routes (Darb Zubayda, the Syrian and Egyptian caravans).
  Sea routes cover every age: Egypt's voyages to Punt, the Gulf route to Dilmun and the Indus,
  the Phoenicians, Greek colonists, Rome's grain ships and its Red Sea route to India, the Vikings,
  Venice and Genoa, the Hanseatic League, the Indian Ocean and the Manila galleons. Click one for its card. The
  "Cities & routes" button in the panel hides them.
- **Who a ruler was:** the state card shows the ruler of the year with a small portrait and the first
  sentence of their Wikipedia article (in the page's language where there is one, with links to the
  article and the picture). In the dynasties chart a tap on a ruler shows the same, with *Go to this
  reign*. These come from Wikipedia when needed, so they need a connection.
- **Present-day borders:** a 2011 map, made from the 2010 one, shows South Sudan (independent 9 July
  2011). `tools/patch_borders.py` also fixes the late maps with public-domain Natural Earth shapes:
  in 1960 the West Bank is Jordan's and Gaza under Egyptian administration (the dataset had both in
  Israel); from 1994 they are Palestine, inside the 1967 lines; East Timor is separate from 2000 and
  Kosovo from 2010. Zaire and Burma show as the Democratic Republic of the Congo and Myanmar.
- **Africa in 1880 and 1900:** `tools/build_africa_maps.py` fills in what the dataset leaves mostly blank.
  1880 gains the larger states, confederations and peoples between the ones it has, in rough outlines drawn
  by hand; where nothing is recorded the map stays grey. 1900 is put together again from the 1914 and 1920
  maps as it stood at the start of that year: colonies as the powers had agreed them, with the states that
  still governed themselves (Sokoto, Wadai, Darfur, the Mauritanian emirates...) cut out of them.
- **The world in 1914:** `tools/build_1914_map.py` puts the 1914 map back to July of that year. The dataset had
  British and Italian Somaliland swapped, later names (Botswana, Malawi, Lesotho...), Georgia, Armenia and
  Azerbaijan apart from Russia, the Manchu dynasty still ruling China, and Chad in French West Africa.
- **The world in 1920:** `tools/build_1920_map.py` puts the 1920 map at the end of that year. The dataset had
  southern Anatolia in Italy and the east in Armenia (the Treaty of Sèvres, never ratified), the USSR two years
  early, Yemen in the Hejaz, and later names (Ghana, Zambia, Malaysia...). Smyrna is still Greek-run.
- **The world in 1880 and 1900, outside Africa:** `tools/build_late_1800s_maps.py` puts the Caucasus, Kars and Bessarabia
  in Russia, Alsace-Lorraine in Germany, Crete and Macedonia in the Ottoman Empire (1880) and Cuba, Puerto Rico, the
  Philippines and Hawaii under the United States (1900), and divides Arabia, Vietnam and Burma as they were.
- **The world in 1945:** `tools/build_1945_map.py` puts that map at the end of the year: the British Raj undivided,
  Palestine and Transjordan as mandates, and the African colonies under their names of the time.
- **The world in 1930 and 1938:** `tools/build_1930s_maps.py` puts the two maps at the end of those years. The dataset had
  eastern Turkey in Armenia, Yemen in the Hejaz, Ireland in the United Kingdom (1930), Izmir in Greece and two owners
  on top of each other in Arabia (1938), and many later names. Manchukuo, Italian East Africa and Burma are drawn in
  1938; the parts of China that Japan occupied are hatched (see Occupied territories). On the 1914 map Kars and Bessarabia
  are Russian, Eastern Thrace Ottoman and Lorraine German. Portuguese Timor is drawn on every map from 1880 to 1967.
- **From 1880 to 1914:** `tools/build_colonial_years_maps.py` adds a map for each year in which a state, a border or a
  name changed (Tunisia 1881, the Congo Free State and Eastern Rumelia 1885, Brazil 1889, Taiwan 1895, Hawaii and Cuba
  1898, Panama 1903, Norway 1905, Korea and South Africa 1910, Libya 1912, the Balkan Wars 1913 and so on). The shapes
  are those of the 1880, 1900 and 1914 maps, and a colony is drawn from the year of the treaty, annexation or conquest
  usually given; real control of the interior often came later. Egypt stays Ottoman in name until 1914.
- **The years of the two world wars:** `tools/build_war_years_maps.py` adds a map for each year between 1914 and 1945 in
  which a state, a border or a name changed (Finland 1917, the new states of 1918, Turkey and the USSR 1922, Manchukuo
  1932, the partition of Poland 1939, of Yugoslavia 1941 and so on), and corrects 1914 (Corsica), 1920 and 1938
  (East Prussia, Danzig, Memel, Vilnius, Fiume, Jehol). Annexations, partitions and civil administrations are shown;
  countries under military occupation keep their own borders and names and are hatched, and Germany's colonies stay German until the
  Treaty of Versailles took effect in January 1920. The lines of 1939-44 in Poland, Yugoslavia and the Soviet west are rough.
- **Cold War maps:** the dataset jumps from 1945 to 1960 and from 1960 to 1994, so
  `tools/build_mid_maps.py` adds the maps between 1945 and 2008 that the dataset does not have, put together from
  the 1945, 1960 and 1994 shapes: the partition of India, two Koreas (1948) and two Germanys (1949–89), North
  and South Vietnam (1954–75), North and South Yemen (1967–89), Bangladesh (1971 on), the Soviet
  Union until 1990 and Yugoslavia until 1991, Czechoslovakia and a united Ethiopia until 1992. Colonies show
  their ruling power on the card ("part of"), and the 1960 map now shows that year's colonies as
  colonies (Algeria, Kenya, Angola, Aden and others) and Tibet in China. The Vietnam and Yemen lines
  are drawn roughly by hand.
  The 1950, 1956 and 1960 maps have the names and ruling powers of the end of those years (Belgian Congo until
  1960, Tanganyika, Malaya without Borneo, Netherlands New Guinea,
  Egypt and Syria joined in the United Arab Republic). From
  1946 to 2008 there is a map for every year in which a border, a name or a ruling power changed (a year without
  a map had no such change), so that the union ends and each new state (Algeria 1962, Kenya
  1963, Zambia 1964, Botswana 1966, Bangladesh 1971, Angola 1975, Zimbabwe 1980) begins on time. On the 1967 map Ifni is still Spanish and dependencies show their ruling power.
  From 1976 on, `tools/build_mid_maps.py` also gives small territories their ruling power, puts Zanzibar back and
  gives islands without an owner to their countries. Serbia and Montenegro are one state on the 1992,
  1994 and 2000 maps, named Serbia and Montenegro on the 2003 map; the 2006 map has Montenegro apart and the 2008 map Kosovo.
- **Occupied territories:** hatched in red over the state they belong to under international law,
  for the years of the occupation, with the occupier and the legal basis (Security Council and
  General Assembly resolutions, the International Court of Justice) on each card: the West Bank and
  East Jerusalem, Gaza and the Golan (1967 on), Sinai (1967–82), Northern Cyprus (1974 on), East
  Timor (1975–99), Namibia (1966–89), Kuwait (1990–91), Abkhazia and South Ossetia (2008 on), Crimea
  and parts of Donetsk and Luhansk (2014 on). The larger areas Russia has held since 2022 are not
  drawn, because the front line keeps moving. The occupations of the two world wars (`tools/build_wartime.py`) are hatched the same
  way, with their dates: 1914-20 from Belgium and Serbia to Iraq, Palestine and Germany's colonies, and 1937-46 from
  China, Poland, Norway and France to the Philippines, the Dutch East Indies and Iran; also Egypt under Britain (1882-1914),
  Ethiopia under Italy (1936-41), the US occupations of Cuba, Nicaragua, Haiti and the Dominican Republic (1899-1934) and the
  Allied occupations of Germany, Austria, Japan and Korea after 1945. Front lines are rough. Western Sahara is hatched in amber as a
  non-self-governing territory, the UN's term.
- **Names of small peoples:** about 1,450 states on the border maps are peoples with no Wikipedia
  article in Arabic, Persian, Urdu or Russian (Australian nations such as the Gurindji and Yorta Yorta,
  Native American peoples such as the Modoc and Zuni). `tools/translit_names.py` spells them sound by
  sound in each language's script, so the map shows غوريندجي and Гуринджи instead of Latin letters.
  Names with English words in them are translated by hand.
- **Trade goods:** a route's card lists what moved along it (silk, spices, incense, gold, salt,
  furs, porcelain, enslaved people and so on, 28 kinds), and while it is open small pictures of
  those goods are spaced along the line on the map.
- **Battles:** *Battles* under “More layers” shows 122 battles and sieges as crossed swords, from
  Megiddo to Normandy (Yarmouk, Qadisiyya, Hattin, Ain Jalut, Manzikert, Lepanto, Waterloo...),
  each in the years just before the one shown, fading with age. Its card says who fought whom and
  who won, in every language; those that are also events open the event's card
  (`data/battles.json`).
- **Monuments and wonders:** *Monuments & wonders* under “More layers” shows 57
  famous buildings from the year they were built: the pyramids and the other wonders of the ancient
  world until they were lost (the Pharos of Alexandria until 1323), the Prophet's Mosque, the Dome
  of the Rock, Hagia Sophia (a church, then a mosque), the Alhambra, Angkor Wat, the Taj Mahal and
  more (`data/monuments.json`).
- **Scholars and discoveries:** *Scholars & discoveries* under “More layers” shows 152
  great works, inventions and discoveries as small lamps coloured by field, in the decades after
  each: paper in China, the paper mills of Baghdad, the House of Wisdom, al-Khwarizmi's *Algebra*,
  Ibn al-Haytham's *Book of Optics*, Ibn Sina's *Canon*, the Maragha observatory, Gutenberg's press,
  Newton, the vaccine, DNA and more. Each card names who made it and lists what came before and
  after it in its line (from al-Zahrawi to Ibn Sina to Ibn al-Nafis to Harvey); tap one to move
  there. The address is `#y=1030&l=en&d=canon` (`data/discoveries.json`).
- **Poets and literature:** *Poets & literature* under “More layers” shows 88 great
  books and poems as small books (al-Khansa, Abu Nuwas, al-Ma'arri, Ibn Arabi, Attar, Navoi, Ghalib,
  Tagore, Du Fu, Sappho, Ovid, Beowulf, Chaucer, Milton, Goethe, Pushkin, Hugo, Dostoevsky, Kafka,
  Gibran, al-Shabbi, al-Sayyab, Qabbani, Tayeb Salih, Borges and Neruda among them). The quiz asks
  which of four works was written first, and near which city one was written. Earlier ones: the epics (Gilgamesh, Homer, the Mahabharata, the Shahnameh, Dante),
  the Mu'allaqat, al-Mutanabbi, Ibn Zaydun, the Burda, Shawqi and Darwish, Khayyam, Rumi, Hafez and
  Iqbal, Kalila and Dimna and the Thousand and One Nights, Hayy ibn Yaqdhan, Genji, Don Quixote,
  Hamlet, Mahfouz and more. The cards work as the discoveries' do, with what came before and after
  (the Burda, then Shawqi's answer to it, then Darwish). They live in `data/discoveries.json` with
  `"lit": 1`.
- **Dynasties side by side:** the button with three bars on the map opens a chart of 116
  dynasties and states as bands on one time axis, by region (the Middle East; Egypt, North Africa
  and al-Andalus; Persia and Central Asia; Europe; South, East and Southeast Asia; Africa; the
  Americas), with a line at the year shown. Show 200, 500 or 1,000 years around it, or all of
  history. Tapping a band shows it under the chart with *Show on the map* and, for 107 of them, its
  rulers in order (the Abbasids from al-Saffah to al-Musta'sim); a ruler moves the map to the middle
  of their reign with the state's card open (`data/dynasties.json`). Dynasties the border maps leave
  out are drawn as outlines, like the Crusader states: the Rashidun Caliphate, the Tulunids, the
  Hamdanids, the Ghassanids and Lakhmids, Palmyra under Zenobia, Akkad and the Kilwa Sultanate. Label
  fixes name the Yuan, Majapahit, Singhasari and the First Saudi State (the Emirate of Diriyah) where
  the maps had the Great Khanate, Kediri and Nejd.
- **Trade goods:** the goods on a route's card (silk, spices, gold, salt, incense, porcelain, furs
  and 21 more) open a card of their own: where the good came from and where it went, and the routes
  that carried it, each opening on the map with the goods along it (`goods` in `data/places.json`).
- **Faster start:** a small script in the page head starts the first files (the interface words,
  the state names, the people and events, and the border map for the year) all at once, instead of
  one after another, and the scripts are preloaded, so on a slow phone the map shows sooner.
- **Poster for printing:** *Save a poster for printing* in the picture menu saves the map at twice
  the size (at least 1,500 pixels wide, so one made on a phone prints sharp) with its key, the era's overview and the people and events of the year in columns.
- **Empire size over time:** a state's card shows a small bar chart of its area on every border map
  it is on, with its largest area and the bar for the year shown marked; tap a bar to go to that
  year. The areas are worked out from the border maps (`_area` in `data/shapes/`, and all of them
  in `data/areas.json`), so they are as rough as the maps. A state drawn twice on one map (the USSR
  in 1920) is counted once, and a state with several names joins them into one chart (the Eastern
  Roman and the Byzantine Empire, Muscovy and the Russian Empire, the Manchu and the Qing Empire);
  a tap on a bar opens it under the name it had then. *Compare with another state* under the
  chart draws a second state as a line over the bars (on a square-root scale, so a much smaller
  state still shows), e.g. the Ottomans against the Safavids.
- **Population of cities:** 123 city cards give an estimated population for the year shown (Baghdad
  about 900,000 in 900, Cordoba, Chang'an, London...) with the estimates it comes from, and the
  dots on the map grow with the city. Between two estimates the figure is worked out from them, and
  says "around"; all ancient and medieval figures are scholars' estimates and differ widely.
  *Largest cities in …*, folded under the era overview in the side panel, lists the five largest
  cities of the year shown, with bars, and changes as the timeline moves (Babylon in 500 BCE,
  Baghdad in 900, Beijing in 1500, London in 1900).
- **More quiz questions:** each round of the quiz now has three questions from these layers: who
  won a battle, near which city a monument stands, what a city was called in a given year (its
  name on the map is hidden while you answer), which of four discoveries came first (on *hard*,
  all within two centuries), or near which city a discovery was made.
- **States the border maps leave out:** the Crusader states (the County of Edessa, the
  Principality of Antioch, the County of Tripoli and the Kingdom of Jerusalem, 1098–1291) are drawn
  as red dashed outlines over the border map, in the shape each had in that year (Antioch and
  Jerusalem shrink after 1187). Click an outline or its name for its card; the address is
  `#y=1140&l=en&g=kingdom-jerusalem`. Five more states are drawn the same way, in purple: the
  Sultanate of Rum (1077–1278), the Danishmendids (1071–1177), the Latin Empire (1204–1261), the
  Empire of Trebizond (1204–1461) and Armenian Cilicia (1080–1375).
- **Journeys and campaigns:** fifteen are drawn as lines with dated stops: Alexander's campaigns,
  Hannibal's march on Italy, the Hijra, Xuanzang's journey to India, Ibn Fadlan's embassy to the
  Volga, Genghis Khan's campaigns, Marco Polo, Mansa Musa's pilgrimage, Ibn Battuta, Zheng He's
  voyages, Columbus's first voyage, Vasco da Gama's voyage to India, Magellan's voyage, Bonaparte
  in Egypt and Syria, and Napoleon's invasion of Russia. The line is solid as far as the traveller had got in the
  current year and faint beyond, with a dot moving along it. The card lists the stops; pick one to
  go to its year and place. Address: `#y=-331&l=en&j=alexander`.
- **State lifespans:** a state's card says how many border maps it is on and from when to when,
  marks those maps on the timeline, and has Earlier map and Later map buttons that step through
  them with the card kept open.
- **Quiz:** the question-mark button starts a round of eight questions: who held a marked place
  in a given year (state names are hidden until you answer), which year a border map is from (the
  year is hidden), and when an event happened. Three more questions join each round from the
  layers: battles, monuments, discoveries, literature and cities (what a city was called in a year,
  which city once had a given name, and which city is the one marked on the map, with city names
  hidden; easy rounds offer far-off cities, hard rounds the nearest ones), which of four events happened first, and which of
  four people was alive in a given year, and who a woman of the atlas is from her card's description, with the words
  of her name hidden (people's and events' markers are hidden for these three). After each answer the map shows it. The number
  keys 1–4 answer too. Before a round you pick a level and an era (antiquity, the middle ages,
  since 1500, since 1900 or all; *Since 1900* asks mostly about the last century's people and events). On the easy level the wrong choices are far apart; on the hard level they
  are neighbouring states or nearby years, and city names are hidden too. Your best score for each
  level and era is kept on this device.
- **3D globe:** the globe button shows the same year on a globe you can turn (drag, arrow keys),
  zoom (wheel, two fingers, +/−) and click, drawn by `js/globe.js` with no library: states, people
  and events, cities, trade and sea routes, journeys, battles, monuments, discoveries and regions
  (occupied territories hatched), over mountains and sea floor from Natural Earth's public-domain
  shaded relief (`assets/relief.jpg`, made by `tools/build_relief.py`; saved for offline use).
  The zoom glides, a flicked globe keeps turning and slows down, and it turns slowly by itself
  while the timeline plays (all of this is off when the system asks for reduced motion; the slow
  turn draws fewer frames on a slow device). State names grow with the state and wrap onto two
  lines, and city names appear as you zoom in without covering other names. Zoomed in, the globe
  loads the full-detail borders, draws them as sharp lines and repaints the part on view at screen
  resolution, so coasts and borders stay crisp. At night the globe
  takes the night map's colours under a starry sky. “More layers” works on the globe too
  (battles, monuments, discoveries, literature, and **state religions**, which colour the globe
  as they colour the map), and **Save & print** saves, prints or makes a poster of the globe view
  as it is, with the globe in the middle of the picture.
  **Compare two years** works on the globe too: the divider splits the globe, the current year on
  the side the language reads from (right in Arabic, left in English), with each side's names.
- **What happened here?** Right-click (or press and hold) any spot, use the pin button, the button
  on a city, monument, battle or event card, or the extra search row under a city: the card
  lists every state that held the spot from 3000 BCE to today (each line jumps to that time), with
  a coloured strip on the timeline's own scale showing who held it when (click a part to go there), and
  the people, events, battles, monuments, discoveries and cities nearby. The states come from
  `data/here/` (quarter-degree grid, 10° tiles fetched as needed; `tools/build_here.py`).
- **Sources and corrections:** every card names its sources (the Wikipedia article, the border map
  and whether the atlas built or corrected it, ruler lists, population estimates, the UN and ICJ
  texts for occupied territories) and has a **Report a mistake** button. On Cloudflare the report is emailed
  to the owner (see "Emailed reports" below); where that is not set up it opens as a new issue of the GitHub project named by `<meta name="atlas-issues" content="owner/repo">` in
  `index.html`, whatever the site's address. Without that tag it is copied for pasting, except on GitHub Pages.
- **Today's borders:** “More layers” in the side panel can draw present-day country borders (as of the 2011
  map) as thin dashed lines over any historical map, with country names from zoom level 4, so you
  can see which modern countries an old empire covered. The choice is remembered.
- **Compare two years:** the split-map button by the zoom buttons shows a second border map
  beside the current one, for example 1200 against 1279. Drag the divider, or use the arrow keys
  on it. The current year stays on the side where reading starts: left in English, right in
  Arabic. The address keeps it: `#y=1200&l=en&cmp=1279`.
- **Guided tours:** the flag button opens short narrated tours, listed from the earliest start to the
  latest: *Ancient Egypt, 2670–30 BCE* (9 stops), *Women who shaped history, 2285 BCE – 2014* (10),
  *The Pacific, 1500 BCE – 1992* (10), *Kingdoms of Africa, 300 BCE – 1896* (8), *The Silk Road,
  138 BCE – 1500* (8), *The rise of Islam, 610–750* (8), *Al-Andalus, 711–1492* (9), *The Crusades,
  1095–1291* (7), *The Mongol Empire, 1206–1405* (6), *The Ottoman Empire, 1299–1922* (10), *The Age of
  Exploration, 1405–1532* (9), *The two world wars, 1914–1945* (8) and *The modern world, 1945–today*
  (11: the UN, partition of India, Bandung, the Year of Africa, the Cuban missile crisis, the Moon
  landing, 1973, the Berlin Wall, the end of the USSR, the Arab Spring and today's connected world).
  The map and the globe draw the tour's path: dashed arcs from stop to stop and a numbered badge
  at each, the current one filled; click a badge to go to that stop.
  Each stop sets the year and the view and opens the matching card. Some stops show two maps
  side by side. Next and Back move between stops, and so do the arrow keys inside the panel.
  Esc ends the tour. A stop can be shared: `#tour=crusades&st=4`.
- **Night theme:** the sun and moon button in the header switches to a dark map and interface.
  With no choice made, the site follows the device's light or dark setting. The choice is kept on
  this device (`atlas.theme`). Border colours, routes and labels change with it so they stay
  readable on the dark map.
- **Save and print:** the picture button by the zoom buttons saves the current view as a PNG
  picture, with the borders, labels, markers, year, a key of what is shown and the credits. On a
  phone it opens the share sheet. *Print the map* prints that same picture, always in the day
  colours to save ink. If a tile server ever refused copying, the picture is saved without the
  base map, and a message says so.
- **Subtitles:** Play closes the menus and cards and says, at the foot of the map, what happens in the part
  of the map on screen: events as they begin, and states that appear, grow, shrink or go. It waits while a
  subtitle is read; the playback options switch this off.
- **Moving borders:** when the border map changes, each state's edge sweeps over the land it gains, and land
  that stays with its state stays still (a state that only changes its name fades to its new colour) (`js/morph.js`). The globe, and devices set to reduce motion, show the new map
  without movement.
- **Year by year:** the arrows beside the year in the header go one year back or on; hold one to keep going.
- **Playback:** the gauge button by Play sets the speed (smooth, or a year, a decade or a
  century per step), whether to stop for a moment at each new border map, and a span to play,
  such as 600 to 1500: *Start here* and *End here* take the current year, and the span is
  drawn on the timeline. The choice is kept on this device (`atlas.play`).
- **Era overviews:** the top of the side panel has a short paragraph on what was happening in
  the world in the period you are looking at, in all ten languages (28 eras in `data/eras.json`,
  from 3000 BC to today). It folds away, and stays folded if you leave it so (`atlas.eraOpen`).
- **Favourites:** the star on every card keeps that person, event, state, city, route or journey
  in your own list on this device (`atlas.favs`), under the *Favourites* tab of the side panel.
  *Share this list* gives a link that opens the list for someone else, who can open any item or
  add them all to their own favourites.
- **Contemporaries:** a person's card lists up to eight others who were alive at the same time
  for at least five years, those who lived nearby or worked in the same field first. Tapping one
  opens their card, in the same year if they were alive then.
- **Rulers by year:** a state's card says who was ruling it in the year on the timeline, with
  buttons for the ruler before and after (they move the timeline into that reign) and the full
  list. There are 94 lists with 1,082 rulers: caliphs (Umayyad, Abbasid, Córdoba, Fatimid), sultans
  (Seljuk, Ayyubid, Mamluk in full, Ottoman, Delhi), Morocco from the Almoravids to today, Mali
  and Songhai, Egypt from the pharaohs to King Farouk, shahs (Achaemenid, Sasanian to Pahlavi,
  Safavid), khans (Mongol, Ilkhanate, Timurid), Mughal, Han, Tang, Song, Ming and Qing emperors,
  Japan's shōguns and emperors, Roman, Byzantine, Holy Roman and Austrian emperors, and the kings
  of England and Britain, France, Castile and Spain, Portugal, Prussia and Russia (`data/rulers.json`).
  Lists marked as partial give the main rulers only. The 57 added for the dynasties chart (the
  Rashidun, the Seljuks of Rum, the Saudi states, the Tulunids and Hamdanids, the Samanids and
  Ghaznavids, the Nasrids and Marinids, Gupta, Korea, the Aztecs and Incas, the USSR and more) are all partial.
- **Family trees:** where Wikidata records the rulers' fathers and mothers, the rulers section has
  a *Family tree* button: it draws the dynasty as a tree (son, brother, cousin and so on), with
  relatives who did not rule in italics where they join two rulers, and the ruler of the year on
  the timeline highlighted. A tap on a ruler moves the timeline into the reign. The links are made
  by `tools/build_ruler_family.py`.
- **Flags by era:** a state's card shows the flag it used in the year on the timeline, with its
  years, from `data/flags.json` (133 flags of 50 states, all on Wikimedia Commons). States that had
  no flag then show no flag, never a later one: the Ottoman card in 1600 has none, in 1900 it has
  the 1844 star and crescent.
- **City names by era:** a city is labelled with the name it had in the year shown, in every
  language, for 67 cities: Byzantium, Constantinople, Istanbul; Hispalis, Ishbiliya, Seville;
  Olisipo, al-Ushbuna, Lisbon; Lutetia, Paris; Madinat al-Salam, Baghdad; Tsaritsyn, Stalingrad,
  Volgograd; Batavia, Jakarta; Bombay, Mumbai; Surra Man Ra'a, Samarra; Akbarabad, Agra. Its card lists all its names with their years, and search finds a city by any of them.
  It also shows **who held the city** over time: the same coloured strip as *What happened here?*, and the state that held it in the year shown.
- **Religions:** *Religions* under “More layers” colours each state by its main or official
  religion in the year shown (Sunni, Shia and Ibadi Islam, the Catholic, Protestant, Orthodox and
  Eastern churches, Judaism, Zoroastrianism, Hinduism, Buddhism, Sikhism, the Chinese and Japanese
  traditions, Tengrism, ancient polytheism, traditional religions, and officially atheist states),
  with a legend of those on the map, and the state's card names it. It is the faith of the state
  or of most of its people, not of everyone in it (`data/religions.json`, 419 states).
- **State shape over time:** a state on two border maps or more shows a small map of its territory
  on each, all in the same frame, so you can watch it grow and shrink; a tap moves the timeline to
  that map.
- **Year search:** typing a year in search offers it first: `1453`, `-44`, `500 BC`, `857 AH`,
  `٨٥٧ هـ`, `500 v. Chr.`, in any of the ten languages and their digits. A plain number is offered as
  a Gregorian year and, when it can be one, a year of the other calendar shown.
- **Date search:** a full date works too: `29 May 1453`, `July 4, 1776`, `1453-05-29`, `29/5/1453`,
  `٢٩ أيار ١٤٥٣`, `29 мая 1453 г.`, or a Hijri date such as `15 Ramadan 1400` or `17 رمضان 2 هـ`. Month
  names come from the browser in English, Arabic and the reader's language, plus the common Arabic
  (Levantine and Egyptian) and Latin spellings of the Hijri months. A date before 15 October 1582 is
  read as Julian, like the atlas's own days; a Hijri date is worked out by the tabular calendar and then
  fitted to Umm al-Qura. Picking it moves the timeline to that year and opens *On this day* at that date,
  the entries of that very day first, with a button back to today.
- **Help:** the ? button in the header opens a short illustrated guide in nine parts (timeline, map,
  people and events, cards, map tools, tours and quiz, On this day and favourites, search, languages);
  on a first visit a note points to it.
- **Share previews:** the page carries Open Graph and Twitter tags with a 1200×630 picture
  (`assets/og.jpg`: the globe in 1250 with the title in English), so a link shows a card
  in chats and posts.
- **Keyboard shortcuts:** ← → move a year (with Shift, ten), `[` `]` the previous or next border
  map, Space plays, `/` searches, `Y` types a year, `+` `−` zoom, `L` the side panel, `F`
  favourites, `N` the night theme, Esc closes, and `?` lists them all. In Arabic, Persian and Urdu
  the keys follow the timeline's direction, and letters work with any keyboard layout.
- **Read aloud:** the speaker button on a card reads its title, description, current ruler and
  Wikipedia summary; the era overview and guided tours have one too. In a tour, *Read aloud* reads
  each stop and then moves on to the next by itself. It uses the device's own voices (the Web
  Speech API), so nothing is sent anywhere by the atlas, and the buttons appear only in languages
  the device has a voice for. Edge has voices for all ten; on Windows others can be added under
  Time & language → Speech.
- **Built-in Arabic voice:** when the device has no Arabic voice, Arabic is read by Piper's
  open-source "Kareem" voice running inside the page (`js/piper-worker.js`). The first press asks
  before downloading it (about 90 MB: the voice from Piper's official Hugging Face page, and the
  ONNX Runtime Web engine and espeak-ng phonemiser from jsDelivr, at pinned versions). A ring on the
  button shows the download; pressing again cancels it. Everything is then kept in the browser
  (`atlas-voice-ar-v1`), so later reading starts in a fraction of a second and works offline. The
  voice is not copied into this site because its training data has no stated licence; the engine
  parts are MIT (ONNX Runtime, piper-phonemize) and GPL-3.0 (espeak-ng data), loaded from their
  published packages. Atlas text has no vowel marks, so each sentence first goes through
  libtashkeel (Musharraf Omer, MIT; 4.8 MB, from its Hugging Face mirror), which adds the short
  vowels, shadda and case endings; dates and abbreviations are spelled out (١٢٥٠ م → للميلاد,
  هـ → للهجرة, ق.م → قبل الميلاد). The marking is good but not perfect: it gets about one letter in
  ten wrong on news text, which can still give a wrong vowel or a doubled consonant.
- **Device voices first:** natural voices are preferred whenever the device has them (Edge's
  “Online (Natural)” voices, Google's, Apple's enhanced ones), and for Arabic those of Saudi Arabia
  or “Arabic (world)”. Edge's Hamed and Zariyah read Fusha far better than the built-in voice.
- **Reading speed and voice:** the gear button next to the speaker (and *Read-aloud settings* in
  About) sets the speed, from slower to faster, and the voice for the language, from those on the
  device and the built-in Arabic voice, with a button to try it. The choice is kept on the device.
- **Phones and tablets:** on a phone the card and the list panel are sheets you can drag by their
  handle: a card has three heights (a peek with the title, half and full), and dragging down
  from the lowest closes it. The timeline is a single row, with the year box behind the calendar
  button, and the credits take one line until tapped. Touch screens get bigger buttons and a
  bigger timeline handle. On a tablet the list starts closed and the card sits at the side.

Everything except Wikipedia is served from this folder, so the
site doesn't depend on any CDN.

- **Links:** the address names the year, the language and any open card, for
  example `#y=1187&l=ar&i=saladin` (a person or event) or
  `#y=1200&l=ar&s=Ayyubid Sultanate` (a state). The link button on a card copies
  it, or opens the share sheet on phones. Back and Forward step through what you
  opened, searched or jumped to; dragging the timeline doesn't add history entries.
- **Timeline:** marks along the top of the track show where events (in their
  category colour) and people (faint, at mid-life) are.
  Border maps fade into each other.
- **Calendars:** the calendar button beside the year box adds one calendar to the Gregorian one, on the
  timeline, the header, the cards, the lists and search: Hijri, Persian (Solar Hijri), Hebrew, Buddhist
  (Thai), Indian (Saka), Ethiopian or Coptic. Every language starts with Gregorian only.
  The year box's calendar menu says which comes first. A calendar other than Hijri is left out of dates
  before its first year. They are listed in `CALENDARS` in `js/calendar.js`.
- **App:** the atlas can be installed on phones and computers, and works offline
  after the first visit. The page's files are saved at once; 15 seconds after the first map is drawn,
  and only when the page is quiet, the light world-view copy of every border map (about 4 MB) is saved
  too. Later visits on a fast connection add the full maps (about 7 MB) and the globe's relief picture,
  and any map you look at is saved as it loads. Offline, a missing full map falls back to its light
  copy. Map tiles you have looked at are kept (up to 1,500).
  Nothing is fetched ahead on a data-saving or 2G connection. Wikipedia text and pictures need a connection,
  except summaries you have already opened.
- **About:** the ⓘ button in the header explains how to use the atlas and lists every
  source and licence. Each card credits the Wikipedia article its text comes from
  (CC BY-SA 4.0) and links the picture's page on Wikimedia Commons, which gives its author and licence.
- **Accessibility:** everything works from the keyboard (the map is one Tab stop: Enter steps onto its
  places, the arrows move between them, Enter opens a card,
  Esc closes it and returns to where you were). Controls are labelled in each language, the
  timeline announces the calendars shown, text meets WCAG AA contrast, and map movements are
  instant when the system asks for reduced motion. States on the map can't be reached with Tab;
  search finds them instead. On touch screens the small timeline dots have
  finger-sized tap areas; the dots stay out of the Tab order, since Previous/Next map does the same.
- **Speed:** the page starts with what the first view needs. The tours and the state-name index
  for search (about 100 KB each) load when first used, and marker pictures are fetched as
  120-pixel thumbnails. Zoomed out, the map draws light copies of the border maps (about 40%
  smaller; `data/borders/lo/`) and loads the full detail when you zoom in. People and events come
  without their descriptions, and only the reader's own language's descriptions are loaded. The
  next border map is fetched ahead only when the page is idle, and not at all on a slow or
  data-saving connection. A first visit downloads about 850 KB (gzipped), under five seconds on
  a slow 4G connection.

## Run it locally

Requires Python 3 (already installed on this machine).

```powershell
python serve.py
```

Then open <http://127.0.0.1:8080>. The page needs a local server because it
loads JSON files. Opening `index.html` directly will not work.

## How it works

It is a plain static site with no build step: HTML, CSS and JavaScript modules.

| Path | What it is |
|---|---|
| `index.html` | Page layout |
| `css/style.css` | All styling. Uses CSS logical properties, so RTL and LTR both work |
| `js/app.js` | Wires everything together: state, URL (`#y=1258&l=ar`), info card, list |
| `js/map.js` | Leaflet map, borders, polity labels, person/event markers |
| `js/globe.js` | The 3D globe view (canvas, orthographic projection) |
| `js/morph.js` | The movement from one border map to the next, and what changed in the view |
| `js/timeline.js` | Timeline with a non-linear scale, Gregorian and Hijri rulers, playback |
| `js/calendar.js` | Gregorian ↔ Hijri conversion (tabular Islamic calendar) |
| `js/i18n.js` | Interface strings, number formatting, language switching |
| `js/names.js` | Localized polity names (dictionary, then Wikipedia, then English) |
| `js/wiki.js` | Wikipedia images, summaries and cross-language titles (cached in the browser) |
| `js/search.js` | The search box: matching across languages and spelling variants (أ/إ/ا, ة/ه, accents) |
| `js/sheet.js` | Draggable bottom sheets for the card and the list panel on phones |
| `js/theme.js` | Day and night themes: the system setting, or the choice saved on this device |
| `js/speech.js` | Reading aloud with the device's voices: picks a voice for the language and reads a sentence or two at a time; falls back to the built-in Arabic voice |
| `js/piper-worker.js` | The built-in Arabic voice (Piper "Kareem"), run in a worker: downloads and keeps the voice and engine, adds vowel marks with libtashkeel, then turns each sentence into sound |
| `js/favs.js` | The favourites list on this device, and the short form of it used in shared links (`#fav=`) |
| `js/export.js` | Draws the current map view, a title band and a key into one picture for saving and printing |
| `data/events.json` | The curated people and events: names and descriptions in all ten languages. This is the file to edit; the site loads what is made from it |
| `data/stats.json` | The atlas in figures (people, events, states, maps...), counted by `tools/build_site_data.py` for the welcome card and the About window |
| `data/photo_credits.json` | Who took each portrait and its licence, from Wikimedia Commons: printed under saved pictures and posters. Made by `tools/build_photo_credits.py` |
| `data/items.json`, `data/desc/*.json` | Made from `data/events.json` by `tools/build_site_data.py`: the entries without descriptions, and the descriptions in each language |
| `data/rulers.json` | Rulers of 37 major states and dynasties by reign, with the border-map state names each list belongs to, their Wikidata ids and parents, and the relatives who join them in family trees (`people`) |
| `data/battles.json` | The battles: year, place, the two sides (named in ten languages under `parties`) and the winner; or the id of the event that is the battle |
| `data/monuments.json` | The monuments and wonders: kind, place, the year built and the year lost, if it was |
| `data/dynasties.json` | The dynasties chart: region, years, names, and the names it has on the border maps |
| `data/areas.json` | Every state's area on each border map, in km² (made by `tools/build_shapes.py`) |
| `data/discoveries.json` | The scholars and discoveries: field, year, place, who made it (a person in `data/events.json`) and the one before it in its line; or the id of the event that is the discovery |
| `data/flags.json` | Each state's flags with the years they were used (files on Wikimedia Commons) |
| `data/religions.json` | The religions (colour and names in ten languages) and each state's religion by period; name patterns for peoples and cultures |
| `data/shapes/*.json` | Each state's outline on every map it is on, for the small maps on its card (made by `tools/build_shapes.py`) |
| `data/eras.json` | The era overviews: each era's years, title and paragraph in ten languages |
| `data/places.json` | Major cities (with their names by era) and routes (with the goods they carried, named in `goods`), and regions (states missing from the border maps, with a shape for each period), with their years, names and descriptions |
| `data/journeys.json` | Journeys and campaigns: their years, names, descriptions and dated stops (a city id, a named place or an unnamed waypoint) |
| `data/tours.json` | The guided tours: each stop's year, view, card and text in ten languages |
| `data/snapshots.json` | Which border map exists for which year, and where to load it from |
| `data/borders/` | The 148 border maps (simplified; 2011 is our own present-day map) and their GPL-3.0 licence |
| `data/borders/lo/` | Light copies of them for the world view, made by `tools/build_lo_borders.py` |
| `data/modern.json` | Present-day borders and country names for the Today's borders layer (from the 2011 border map) |
| `data/corrections.json` | Our fixes to wrong labels in the border maps, each with its reason |
| `data/polities.json` | Generated index of every state name and the maps it appears on (for search) |
| `data/names/*.json` | State names per language: Arabic curated by hand, the others from Wikipedia plus hand-translated `*.overrides.json` |
| `locales/*.json` | Interface strings per language |
| `LICENSE`, `LICENSES.md` | The GPL-3.0 text, and which licence covers which part |
| `vendor/` | Leaflet 1.9.4 and the Amiri and IBM Plex Sans Arabic fonts (OFL), copied locally |
| `tools/build_polity_index.py` | Rebuilds `data/polities.json` |
| `tools/build_peoples.py` | Writes `data/peoples.json`: the names on the border maps that are peoples and cultures, which the map writes more lightly than states |
| `tools/simplify_borders.py` | Simplifies the original border maps into `data/borders/` |
| `tools/update_sw.py` | Updates the offline file list and version in `sw.js`, after running the two tools below |
| `tools/build_photo_credits.py` | Looks up the author and licence of new people's portraits for `data/photo_credits.json` (needs the internet; `--all` looks all of them up again) |
| `tools/build_site_data.py` | Writes `data/items.json` and `data/desc/*.json` from `data/events.json`, and counts `data/stats.json` |
| `tools/build_shapes.py` | Writes `data/shapes/` from the light border maps |
| `tools/build_lo_borders.py` | Writes the light border maps in `data/borders/lo/` |
| `tools/build_ruler_family.py` | Fetches the rulers' fathers and mothers from Wikidata into `data/rulers.json` |
| `tools/validate_data.py` | Checks the data for mistakes (run it after editing; see below) |
| `tools/build_modern.py` | Rebuilds `data/modern.json` from the 2011 border map |
| `tools/patch_borders.py` | Fixes the late maps from Natural Earth shapes and makes the 2011 map; writes `tools/occupied_shapes.json` |
| `tools/build_tiles.py` | Makes the three base maps (`assets/tiles/`) from Natural Earth's public-domain pictures |
| `tools/build_relief.py` | Makes the globe's relief pictures from Natural Earth's gray shaded relief |
| `tools/build_here.py` | Writes `data/here/`: which state held each spot on every border map |
| `tools/build_africa_maps.py` | Fills in Africa on the 1880 and 1900 maps (needs Natural Earth's ne_50m_admin_0_countries.geojson) |
| `tools/build_1914_map.py` | Corrects the names, rulers and wrong borders of the 1914 map (run after `build_africa_maps.py`) |
| `tools/build_1920_map.py` | Corrects the names, rulers and wrong borders of the 1920 map (run after `build_1914_map.py`) |
| `tools/build_1930s_maps.py` | The same for the 1930 and 1938 maps (run after `build_1920_map.py`) |
| `tools/build_late_1800s_maps.py` | The same for the 1880 and 1900 maps outside Africa (run after `build_africa_maps.py` and `build_1914_map.py`, with the same Natural Earth file) |
| `tools/build_1945_map.py` | The same for the 1945 map (run after `build_1930s_maps.py`) |
| `tools/build_war_years_maps.py` | The maps between 1914 and 1945 and corrections to 1914, 1920, 1930 and 1938 (run after `build_1945_map.py`, before `build_mid_maps.py`) |
| `tools/build_colonial_years_maps.py` | The maps between 1880 and 1914 and small corrections to 1880 and 1900 (run after `build_war_years_maps.py`) |
| `tools/build_mid_maps.py` | Makes the 1950, 1956, 1967, 1976, 1983 and 1992 maps and corrects the 1960 one |
| `tools/build_occupied.py` | Adds the occupied territories to `data/places.json` as regions |
| `tools/build_wartime.py` | Adds the lands occupied in the two world wars to `data/places.json` as regions, with shapes from the border maps |
| `tools/build_names.py`, `tools/build_item_names.py` | Fetch state, person, event, city and ruler names in other languages from Wikipedia |
| `sw.js`, `manifest.webmanifest`, `assets/icons/` | Service worker, app manifest and icons (installable, offline) |

### Border data

Borders come from the open project
[historical-basemaps](https://github.com/aourednik/historical-basemaps)
(GPL-3.0): 48 world snapshots from 3000 BCE to 2010, ninety-nine maps made from them (for years between 1881 and 2008) and a present-day map for 2011 on. The map shows the latest
snapshot at or before the selected year, and the badge at the bottom of the map
names that year.

The files are copied into `data/borders/` from commit
`2bc211ee968eef5706857a171e68c199ae47c80f` of that project. If a file is missing
there, the page loads the same commit from the jsDelivr CDN instead. The licence
file must stay with them.

They are simplified versions of the originals: 61 MB in total became 21 MB
(6.8 MB once a host compresses them; a page loads one map at a time, about 140 KB).
The simplification drops detail smaller than about 5 km, shares borders between
neighbours so no gaps open up, and keeps every island at close to its real size.
Cities on the coast such as Athens and Istanbul stay inside their states.
The only shapes lost are zero-area slivers and specks of a few square kilometres.
`python tools/validate_data.py --map` lists which state each marker falls in. To redo it,
for example with a newer version of the data, download the original
`geojson/world_*.geojson` files into a folder and run (Node.js is needed):

```powershell
python tools/simplify_borders.py C:\path\to\originals
```

If the border files change, also change `BORDERS_CACHE` in `sw.js` so that
installed copies download the new maps.

The data is approximate and has known errors. `data/corrections.json` renames
the ones we know of, for example Egypt in the 1200 map, which the dataset calls
Fatimid although that dynasty ended in 1171. Only names change, never shapes.
The state's card explains the fix and gives the dataset's original name. To add
a fix, add an entry under the map's year with the dataset's `NAME`, the new
`NAME`, and a `why` in each language. Then run:

```powershell
python tools/build_polity_index.py
python tools/build_peoples.py
```

### Adding a tour

Add a tour to `data/tours.json`. The list sorts itself by each tour's first stop. Each stop has a `year`, a map `center` (`[lat, lng]`) and
`zoom`, a `title` and `text` in each language, and optionally one of `item` (a person or event
id), `polity` (a state name as on that year's map), `city` or `route` (ids from
`data/places.json`), `region` or `journey` (from `data/journeys.json`), whose card opens. It can also have `compare`: a border-map year to show
beside it. Then run `python tools/validate_data.py` and `python tools/update_sw.py`.

### Adding people and events

Add an entry to `data/events.json` (then run `python tools/update_sw.py`, which also writes the
files the site loads from it):

```json
{ "id": "unique-id", "type": "person", "cat": "science",
  "start": 965, "end": 1040, "lat": 30.03, "lng": 31.23,
  "wiki": "Ibn al-Haytham",
  "name": { "ar": "ابن الهيثم", "en": "Ibn al-Haytham" },
  "desc": { "ar": "…", "en": "…" } }
```

For a living person leave out `end` and add `"alive": true`: they stay on the map up to today,
their dates read "1997 –", their card and search result say "living", and the "Living people only"
switch in the legend shows just them. (A person with neither is shown for 60 years from birth.)
Add `"woman": true` to a woman's entry: the "Women only" switch shows just them. A `"day": "MM-DD"`
(the Gregorian day it began, or a person's birthday) and `"endDay"` (the day it ended, or died) feed
the **On this day** tab beside *In this era* and *Favourites*: it lists who was born or died and what
happened on today's date, in the calendars shown, with how many years ago; on a day with nothing it shows
the next day that has something. A card with a known day gives it in full, in the calendars shown
("Born 14 June 1928 CE · 25 Dhuʻl-Hijjah 1346 AH"). Days are written as the sources give them: in the
Julian calendar before 15 October 1582 (the card says so), in the Gregorian after; the Hijri date is
worked out from the same day. Most days come from Wikidata, taken only where its year matches the card's.
A person's card also gives their age in the chosen year ("aged about 15 in 2012"), counted from
the birth year alone.

- `type`: `person` (shown while alive, from `start` to `end`) or `event` (shown near its date)
- `cat`: `politics`, `war`, `science`, `religion`, `culture` or `exploration`
- Years: negative means BCE
- `wiki`: the English Wikipedia title. The picture comes from it, and so do the summary and link in each language.
- `noImage: true`: never shows a picture. It is used for prophets and the Companions.

Then check the data:

```powershell
python tools/validate_data.py
```

It reports missing fields, impossible dates (there is no year 0), duplicate ids, unknown
categories and untranslated interface strings. It also checks cities, routes, regions, journeys and tours:
every name and text in every language in `locales/index.json`, that a region's shapes cover its years without gaps,
that a journey's stops are in date order from its first year to its last,
and that each tour stop's person, event, city, route, region or state exists in that year. Add `--map` to list which state each
marker falls in on its map (useful for catching swapped coordinates), and `--online`
to check that every Wikipedia title exists and isn't a redirect or disambiguation page.

### Adding a language (for example Italian)

1. Add `{ "code": "it", "name": "Italiano", "dir": "ltr", "numbering": "latn" }` to `locales/index.json`
   (`"dir": "rtl"` for right-to-left scripts; `numbering` can be `arab` or `arabext` for Arabic or Persian digits).
2. Copy `locales/en.json` to `locales/it.json` and translate it. `python tools/validate_data.py` lists any strings still missing.
3. Fetch names from Wikipedia: `python tools/build_names.py it` for states and
   `python tools/build_item_names.py it` for people, events and cities.
4. Add `"it"` text to the tours, routes, regions, journeys and correction notes. The validator lists
   each one still missing. Descriptions in `data/events.json` are optional: until they are written,
   they show in English.
5. Run `python tools/update_sw.py`.

Names taken from Wikipedia are checked against the hand-curated Arabic list; English names that
match the wrong article (the weather "Hail", NASA...) are listed in `tools/names_skip.json` and stay in
English. A file `data/names/it.overrides.json` can correct any name by hand.

All 1161 descriptions are written in all ten languages. State names are translated wherever
Wikipedia or the overrides have them. About 1,600 names stay in English in every language:
these are mostly Native American nations on the 1492–1815 maps, which are proper names.

Wikipedia summaries and images switch language automatically.

## Licence

© 2027 Atlas through Time. The code is under [GPL-3.0](LICENSE), and the texts and data written for the atlas are under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The border maps, base maps, fonts and
other parts made by others keep their own licences: [LICENSES.md](LICENSES.md) lists which is which.

## Putting it online

It is a static site, so any static host works, and there is nothing to build.

**Option A: GitHub Pages (free)**
1. Create a GitHub repository and push this folder to it.
2. In the repository, open Settings → Pages, choose *Deploy from a branch* → `main` / root.
3. The site goes live at `https://<user>.github.io/<repo>/`.

The `CNAME` file names the domain for GitHub Pages; leave it out for another host.

**Option B: Cloudflare Workers (free)**
1. In the Cloudflare dashboard, open Workers & Pages → Create → import the GitHub repository. No build command;
   the deploy command is `npx wrangler deploy`. Every push to `main` then goes live.
2. Under the Worker's Settings → Domains & Routes, add the domain.

The atlas at https://atlasthroughtime.com/ is set up for this: `wrangler.jsonc` describes the site, `.assetsignore`
lists what is not uploaded, and `_headers` says how long browsers keep the base maps and fonts.

*Emailed reports.* `worker/index.js` receives "Report a mistake" at `/api/report` and emails it. Until both steps
are done, the button opens GitHub instead:
1. Compute → Email Service → Email Sending → Onboard Domain, and under Email Routing → Destination addresses add
   and confirm the address that should get the reports. Sending to a confirmed address is free.
2. In the Worker's Settings → Variables and Secrets, add a **Secret** named `REPORT_TO` with that address. Deleting it
   turns emailed reports off. On another domain, change the sender in `worker/index.js` and `wrangler.jsonc`.

It accepts 3 reports a minute from one reader and about 10 in all.

**Option C: your own domain**
- Point the domain at whichever host you chose. Both options above support custom domains with free HTTPS.

After changing any of the site's files, run this so installed copies pick up the change:

```powershell
python tools/update_sw.py
```

Offline use and installing need HTTPS, which all three options above provide (or `localhost`).

Before launch, consider:
- On a new address, replace `https://atlasthroughtime.com/` in `index.html`, `privacy.html`,
  `sitemap.xml` and `robots.txt`, and the host's name in `privacy.html`. Reports of mistakes go to the
  GitHub project named in the `atlas-issues` tag of `index.html`, on any address.
- GitHub Pages limits a site to 1 GB and files to 100 MB; the border maps (61 MB in all, the largest 3.5 MB) fit.
