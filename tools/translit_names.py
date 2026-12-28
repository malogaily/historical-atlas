"""Write the names of small peoples in Arabic, Persian, Urdu and Russian script.

    python tools/translit_names.py

Many states on the border maps are peoples with no Wikipedia article in these languages
(Australian nations such as the Gurindji, Native American peoples such as the Modoc), so the
map showed them in Latin letters. This spells each such name, sound by sound, in the language's
own script. Only names with no translation are touched, and only proper names: a name with
ordinary English words in it ("hunter-gatherers", "Kingdom of") is left for a translator.
Arabic goes into data/names/ar.json (the hand-written list); the others into
data/names/<lang>.overrides.json, so tools/build_names.py keeps them. Run it after build_names.
"""
import json
import pathlib
import re
import sys
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
ENGLISH = re.compile(
    r"\b(hunters?|gatherers|farmers|herders|nomads|peoples?|tribes?|culture|complex|kingdom|empire|state|states|city|"
    r"cities|confederacy|confederation|sultanate|khanate|emirate|republic|principality|duchy|county|island|islands|colony|"
    r"colonies|protectorate|territory|of|and|the|north|south|east|west|northern|southern|eastern|western|upper|lower|"
    r"great|new|united|chiefdoms?|caliphate|dynasty|federation|union|french|british|spanish|portuguese|dutch|german|"
    r"italian|russian|ottoman|chinese|japanese|arab|central|coast|mandate|occupied|zone|federal|socialist|soviet|"
    r"democratic|free|saint|st|focus|miller|porter|bidwell|minor|other|lands?|horizon|phase|period|tradition|"
    r"settlements?|trading|company|reserve|mission|missions|fort|bay|river|lake|mountains?|valley|plains?|desert|forest)\b",
    re.I)
VOWELS = set('aeiouy')


def plain(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


def tokens(word):
    """Split a Latin word into sound units: ('C', 'sh'), ('V', 'ai') and so on."""
    w = plain(word).lower().replace('’', "'")
    w = re.sub(r"[^a-z]", '', w)
    out = []
    i = 0
    while i < len(w):
        for unit in ('ngg', 'tch', 'sch'):
            if w.startswith(unit, i):
                out.append(('C', {'ngg': 'ng', 'tch': 'ch', 'sch': 'sh'}[unit])); i += 3; break
        else:
            two = w[i:i + 2]
            if two in ('sh', 'ch', 'th', 'kh', 'gh', 'ph', 'ng', 'ny', 'tj', 'dj', 'zh', 'qu', 'wh', 'ck', 'rr', 'll', 'ss', 'tt', 'nn', 'mm', 'pp', 'bb', 'dd', 'gg', 'kk'):
                if two[0] == two[1]:
                    out.append(('C', two[0]))
                elif two == 'qu':
                    out += [('C', 'k'), ('C', 'w')]
                elif two == 'ck':
                    out.append(('C', 'k'))
                elif two == 'wh':
                    out.append(('C', 'w'))
                else:
                    out.append(('C', two))
                i += 2
                continue
            if two in ('ai', 'ay', 'ei', 'ey', 'au', 'aw', 'oi', 'oy', 'ou', 'ee', 'oo', 'aa', 'ii', 'uu', 'ea', 'ie', 'ue'):
                nxt = w[i + 2:i + 3]
                # "ay" / "aw" before a vowel is a vowel then a consonant (Kayapo: ka-ya-po)
                if two[1] in 'yw' and nxt in VOWELS:
                    out.append(('V', two[0])); i += 1; continue
                out.append(('V', {'ey': 'ai', 'ay': 'ai', 'ei': 'ai', 'aw': 'au', 'oy': 'oi', 'ou': 'u', 'ee': 'i', 'oo': 'u',
                                  'aa': 'a', 'ii': 'i', 'uu': 'u', 'ea': 'ia', 'ie': 'i', 'ue': 'u'}.get(two, two)))
                i += 2
                continue
            c = w[i]
            if c == 'y':
                out.append(('C', 'y') if (i + 1 < len(w) and w[i + 1] in VOWELS) else ('V', 'i'))
            elif c == 'w':
                out.append(('C', 'w') if (i + 1 < len(w) and w[i + 1] in VOWELS) else ('V', 'u'))
            elif c in VOWELS:
                out.append(('V', c))
            elif c == 'c':
                out.append(('C', 's' if w[i + 1:i + 2] in ('e', 'i', 'y') else 'k'))
            elif c == 'x':
                out += [('C', 'k'), ('C', 's')]
            else:
                out.append(('C', c))
            i += 1
    # a silent English final e (Cayuse, Kalispel is fine): after a consonant, in a longer word
    lw = plain(word).lower()
    if (len(out) > 3 and out[-1] == ('V', 'e') and re.search(r'[aeiou][cdklmnpstvz]e$', lw)):
        out.pop()
    return out


AR_C = {'b': 'ب', 'd': 'د', 'f': 'ف', 'g': 'غ', 'h': 'ه', 'j': 'ج', 'k': 'ك', 'l': 'ل', 'm': 'م', 'n': 'ن', 'p': 'ب', 'r': 'ر',
        's': 'س', 't': 'ت', 'v': 'ف', 'w': 'و', 'y': 'ي', 'z': 'ز', 'q': 'ك', 'sh': 'ش', 'ch': 'تش', 'th': 'ث', 'kh': 'خ', 'gh': 'غ',
        'ph': 'ف', 'ng': 'نغ', 'ny': 'ني', 'tj': 'تج', 'dj': 'دج', 'zh': 'ج'}
AR_V = {'a': 'ا', 'e': 'ي', 'i': 'ي', 'o': 'و', 'u': 'و', 'ai': 'اي', 'au': 'او', 'oi': 'وي', 'ia': 'يا'}
AR_V0 = {'a': 'أ', 'e': 'إي', 'i': 'إي', 'o': 'أو', 'u': 'أو', 'ai': 'آي', 'au': 'أو', 'oi': 'أوي', 'ia': 'إيا'}
FA_C = {**AR_C, 'g': 'گ', 'p': 'پ', 'ch': 'چ', 'k': 'ک', 'y': 'ی', 'ny': 'نی', 'zh': 'ژ', 'ng': 'نگ', 'v': 'و', 'th': 'ت'}
FA_V = {k: v.replace('ي', 'ی') for k, v in AR_V.items()}
FA_V0 = {'a': 'آ', 'e': 'ای', 'i': 'ای', 'o': 'او', 'u': 'او', 'ai': 'آی', 'au': 'آو', 'oi': 'اوی', 'ia': 'ایا'}
RU_C = {'b': 'б', 'd': 'д', 'f': 'ф', 'g': 'г', 'h': 'х', 'j': 'дж', 'k': 'к', 'l': 'л', 'm': 'м', 'n': 'н', 'p': 'п', 'r': 'р',
        's': 'с', 't': 'т', 'v': 'в', 'w': 'в', 'y': 'й', 'z': 'з', 'q': 'к', 'sh': 'ш', 'ch': 'ч', 'th': 'т', 'kh': 'х', 'gh': 'г',
        'ph': 'ф', 'ng': 'нг', 'ny': 'нь', 'tj': 'дж', 'dj': 'дж', 'zh': 'ж'}
RU_V = {'a': 'а', 'e': 'е', 'i': 'и', 'o': 'о', 'u': 'у', 'ai': 'ай', 'au': 'ау', 'oi': 'ой', 'ia': 'иа'}


def arabic_word(word, persian=False, urdu=False):
    C, V, V0 = (FA_C, FA_V, FA_V0) if persian else (AR_C, AR_V, AR_V0)
    t = tokens(word)
    s = ''
    for i, (kind, u) in enumerate(t):
        if kind == 'C':
            s += C.get(u, '')
        elif i == 0:
            s += V0.get(u, '')
        else:
            # two vowels in a row: a hamza seat keeps them apart (Kaiowa is fine, Moa → موا)
            s += V.get(u, '')
    s = s.replace('نيي', 'ني').replace('نیی', 'نی')
    if persian and t and t[-1] == ('V', 'a'):
        s = s[:-1] + 'ا'
    if urdu:
        s = s.replace('ه', 'ہ').replace('ک', 'ک')
        if t and t[-1] in (('V', 'e'), ('V', 'i')) and s.endswith('ی'):
            s = s[:-1] + 'ی'
    return s


def russian_word(word):
    t = tokens(word)
    s = ''
    for i, (kind, u) in enumerate(t):
        prev = t[i - 1] if i else None
        if kind == 'C' and u == 'y' and i + 1 < len(t) and t[i + 1][0] == 'V' and t[i + 1][1] in ('a', 'u', 'e', 'o'):
            # ya, yu, ye, yo are one letter in Russian
            s += {'a': 'я', 'u': 'ю', 'e': 'е', 'o': 'йо'}[t[i + 1][1]]
            t[i + 1] = ('X', '')
            continue
        if kind == 'X':
            continue
        if kind == 'C':
            s += RU_C.get(u, '')
        else:
            v = RU_V.get(u, '')
            if u == 'e' and (i == 0 or (prev and prev[0] == 'V')):
                v = 'э'
            s += v
    for a, b in (('ньи', 'ни'), ('нье', 'не'), ('ньа', 'ня'), ('ньу', 'ню')):
        s = s.replace(a, b)
    return s[:1].upper() + s[1:]


def spell(name, how):
    """The whole name, word by word, keeping its brackets, slashes and hyphens."""
    parts = re.split(r"([\s/()\-]+)", name)
    out = []
    for p in parts:
        if not p or re.fullmatch(r"[\s/()\-]+", p):
            out.append(p.replace('-', '-') if p else p)
        else:
            out.append(how(p))
    return ''.join(out).strip()


HOW = {
    'ar': lambda w: arabic_word(w),
    'fa': lambda w: arabic_word(w, persian=True),
    'ur': lambda w: arabic_word(w, persian=True, urdu=True),
    'ru': russian_word,
}


def eligible(name):
    if not name.strip() or ENGLISH.search(name) or re.search(r'(ians|ans|ese|ites)\b|\b(turkish|swedish|danish|polish|finnish|kurdish|irish|scottish|english|cypriot)\b', name, re.I):
        return False  # English plurals and adjectives (Curonians) need a translator
    return bool(re.fullmatch(r"[A-Za-zÀ-ÿ’'\-/ ()]+", name)) and any(c.isalpha() for c in name)


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    names = json.loads((ROOT / 'data/polities.json').read_text(encoding='utf-8'))['names']
    base = lambda n: re.sub(r'\s*\(.*\)$', '', n).strip()
    for lang, how in HOW.items():
        table = json.loads((ROOT / f'data/names/{lang}.json').read_text(encoding='utf-8'))
        over_path = ROOT / f'data/names/{lang}.overrides.json'
        over = json.loads(over_path.read_text(encoding='utf-8')) if over_path.exists() else {}
        target = table if lang == 'ar' else over
        added = 0
        for n in names:
            if table.get(n) or table.get(base(n)) or over.get(n) or not eligible(n):
                continue
            target[n] = spell(n, how)
            if lang != 'ar':
                table[n] = target[n]
            added += 1
        (ROOT / f'data/names/{lang}.json').write_text(
            json.dumps(table, ensure_ascii=False, indent=1 if lang == 'ar' else None) + ('\n' if lang == 'ar' else ''), encoding='utf-8')
        if lang != 'ar':
            over_path.write_text(json.dumps(over, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(lang, added, 'names spelled')


if __name__ == '__main__' and '--sample' in sys.argv:
    sys.stdout.reconfigure(encoding='utf-8')
    for n in sys.argv[sys.argv.index('--sample') + 1:]:
        print(n, '|', *(spell(n, HOW[l]) for l in HOW), sep=' | ')
elif __name__ == '__main__':
    main()
