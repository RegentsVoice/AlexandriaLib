"""Text preparation for speech. Add technical abbreviations here as needed."""

import re

# Patterns match complete abbreviations. Longer forms go first.
_ABBREVIATIONS = [
    (r"до\s+н\.\s*э\.", "до нашей эры"),
    (r"н\.\s*э\.", "нашей эры"),
    (r"т\.\s*е\.", "то есть"),
    (r"т\.\s*д\.", "так далее"),
    (r"т\.\s*п\.", "тому подобное"),
    (r"т\.\s*к\.", "так как"),
    (r"т\.\s*н\.", "так называемый"),
    (r"проф\.", "профессор"),
    (r"д-р(?!\w)", "доктор"),
    (r"им\.", "имени"),
    (r"руб\.", "рублей"),
    (r"коп\.", "копеек"),
    (r"млн\.", "миллионов"),
    (r"млрд\.", "миллиардов"),
    (r"тыс\.", "тысяч"),
    (r"стр\.", "страница"),
    (r"рис\.", "рисунок"),
    (r"см\.", "смотри"),
]
_RULES = [(re.compile(r"(?<!\w)(?:" + pattern + r")", re.IGNORECASE), replacement)
          for pattern, replacement in _ABBREVIATIONS]

_DIGITS = ("ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять")
_SMALL = _DIGITS + ("десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать",
                     "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать")
_TENS = ("", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто")
_HUNDREDS = ("", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот")


def _speak_number_heading(text: str) -> str:
    words = []
    for token in re.findall(r"[0-9]+|[.,+\-–—](?=[0-9])", text):
        if token in ".,+-–—":
            words.append({".": "точка", ",": "запятая", "+": "плюс", "-": "тире", "–": "тире", "—": "тире"}[token])
        elif len(token) > 3 or (len(token) > 1 and token[0] == "0"):
            words.extend(_DIGITS[int(digit)] for digit in token)
        else:
            number = int(token)
            if number >= 100:
                words.append(_HUNDREDS[number // 100])
                number %= 100
                if not number:
                    continue
            if number < 20:
                words.append(_SMALL[number])
            else:
                words.append(_TENS[number // 10])
                if number % 10:
                    words.append(_DIGITS[number % 10])
    return " ".join(words)


def expand_abbreviations(text: str) -> str:
    for pattern, replacement in _RULES:
        def replace(match, value=replacement):
            return value[:1].upper() + value[1:] if match.group(0)[:1].isupper() else value
        text = pattern.sub(replace, text)
    return text


def normalize_for_tts(text: str) -> str:
    t = (text or "").strip()
    if not t:
        return ""
    # Spell out numeric headings before passing them to the speech models.
    if re.fullmatch(r"[0-9\s.,:;!?…+\-–—]+", t) and re.search(r"[0-9]", t):
        return _speak_number_heading(t) + "."
    heading = re.fullmatch(r"((?:глава|часть|раздел|том)\s+)([0-9]+(?:\.[0-9]+)*)[.)]?", t, re.IGNORECASE)
    if heading:
        return heading.group(1) + _speak_number_heading(heading.group(2)) + "."
    for ch in ["\x00", "\ufeff", "\u200b", "\u200c", "\u200d", "\ufeff"]:
        t = t.replace(ch, "")
    t = t.replace("\r\n", "\n").replace("\r", "\n")
    t = t.replace("\u00a0", " ")
    for a, b in [
        ("\u2026", "..."),
        ("\u2022", ","),
        ("\u2014", " — "),
        ("\u2013", " — "),
        ("\u2012", " — "),
        ("\u2212", "-"),
        ("\u00ab", "\""),
        ("\u00bb", "\""),
        ("\u201c", "\""),
        ("\u201d", "\""),
        ("\u201e", "\""),
        ("\u2018", "'"),
        ("\u2019", "'"),
        ("\u00b4", "'"),
        ("`", "'"),
    ]:
        t = t.replace(a, b)
    t = re.sub(r"-{2,}", " — ", t)
    t = re.sub(r"\.{4,}", "...", t)
    t = re.sub(r"!{2,}", "!", t)
    t = re.sub(r"\?{2,}", "?", t)
    t = expand_abbreviations(t)
    t = re.sub(r"([.!?…])([A-Za-zА-Яа-яЁё])", r"\1 \2", t)
    t = re.sub(r"([,;:])([^\s\d])", r"\1 \2", t)
    t = re.sub(r"\s*—\s*", " — ", t)
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"\s+([,.;:!?…])", r"\1", t)
    if t and t[-1] not in ".!?…:":
        if re.search(r"[0-9A-Za-zА-Яа-яЁё]$", t):
            t = t + "."
    return t.strip()

