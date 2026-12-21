const fs = require("node:fs");
const path = require("node:path");

const ivory = "#fff2cf", gold = "#ffc668", ink = "#162533";
const pathD = (d, fill = ivory) => `<path fill="${fill}" d="${d}"/>`;
const line = (d, stroke = ink, width = 2.4) =>
  `<path fill="none" stroke="${stroke}" stroke-width="${width}" d="${d}"/>`;
const dot = (x, y, r, fill = ivory) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const mirror = svg => svg + `<g transform="translate(64 0) scale(-1 1)">${svg}</g>`;
const star = (x, y, r) => `<g transform="translate(${x} ${y}) scale(${r / 10})">` +
  pathD("M0 -10 Q1 -1 9 0 Q1 1 0 10 Q-1 1 -9 0 Q-1 -1 0 -10Z", gold) + "</g>";
const book = mirror(pathD("M11 23Q21 21 31 27V49Q22 43 11 45Z")) +
  mirror(line("M16 30Q22 29 26 32M16 36Q22 35 26 38"));
const moon = pathD("M39 10A22 22 0 1 0 54 39A18 18 0 0 1 39 10Z");
const palettes = {
  sea: ["#227b80", "#102d39"], sky: ["#356da1", "#142639"],
  moss: ["#527748", "#163531"], ruby: ["#b54845", "#431e26"],
  amber: ["#ad642e", "#462622"], night: ["#344f6b", "#091523"],
  rose: ["#a64b60", "#432431"]
};

const icons = {
  a01: ["sea", book + star(32, 16, 9) + star(44, 15, 4)],
  a02: ["moss", line("M31 43C12 34 37 35 32 22", gold, 10) +
    '<g transform="translate(6 -1) scale(.92)">' +
    dot(32, 22, 12, gold) + mirror(dot(26, 22, 6.8, ink) + dot(26, 22, 4.2) +
      dot(27, 23, 2, ink)) + line("M30 30Q32 32 34 30", ink, 1.8) + '</g>' +
    mirror(pathD("M10 33Q21 32 32 39V54Q22 48 10 49Z", ink) +
      pathD("M12 35Q22 35 31 41V51Q22 46 12 47Z") +
      line("M16 40Q22 40 27 43", "#795532", 1.8))],
  a03: ["amber", pathD("M12 17H21V47H12ZM23 11H33V47H23Z") +
    pathD("M34 19L43 16L53 44L44 47ZM10 49H54V52H10Z", gold) +
    line("M14 23H19M25 18H31M25 41H31M39 24L43 23")],
  a04: ["ruby", pathD("M32 9L51 16V29Q51 44 32 54Q13 44 13 29V16Z", gold) +
    pathD("M32 14L46 19V29Q46 41 32 48Q18 41 18 29V19Z", ink) +
    line("M23 30L30 37L41 24", ivory, 4)],
  a05: ["sea", line("M13 37V30A19 19 0 0 1 51 30V37", ivory, 4) +
    mirror(pathD("M18 31H21V50H18Q10 50 10 41T18 31Z")) +
    line("M26 35V41M32 28V48M38 33V43", gold, 3.5)],
  a06: ["amber", pathD("M14 48Q16 18 52 10L47 24L38 27L44 28Q36 43 19 43Z") +
    line("M17 44L39 22") + line("M13 49L20 41M24 50H50", gold, 3)],
  a07: ["rose", mirror(pathD("M30 27C8 3 3 31 22 34C9 39 20 57 30 39Z") +
    line("M28 31L17 23M27 37L22 42") + line("M31 25L26 16", gold)) +
    line("M32 26V43", gold, 4) + dot(32, 24, 3, gold)],
  a08: ["moss", line("M12 49L49 12", ivory) +
    line("M12 49Q32 53 41 41Q53 32 49 12", gold, 4) +
    line("M37 45L45 37", ivory, 5)],
  a09: ["night", book + pathD("M17 17Q32 2 47 17Q32 32 17 17Z", gold) +
    dot(32, 17, 6, ink) + dot(32, 17, 2.5)],
  a10: ["sky", pathD("M11 15L25 11L39 16L53 12V47L39 51L25 46L11 50Z") +
    line("M25 12V46M39 16V50M16 39L22 33M30 27L35 25") +
    dot(46, 23, 7, ink) + star(46, 23, 7)],
  a11: ["sky", pathD("M8 48L23 24L28 30L38 12L56 48Z") +
    pathD("M13 48L23 32L27 38L34 31L38 35L43 30L52 48Z", ink) +
    pathD("M19 48L27 41L32 44L42 37L48 48Z", gold) + star(18, 17, 7)],
  a12: ["ruby", mirror(pathD("M8 54L23 45L32 54ZM8 18L15 22V26ZM8 43L16 36V40Z", gold)) +
    pathD("M16 25Q13 9 32 9T48 25L45 40L36 51H28L19 40Z", ink) +
    pathD("M20 20L25 16L32 18L39 16L44 20L42 37L35 47H29L22 37Z") +
    mirror(pathD("M18 23L31 26V32L19 30Z", ink) + line("M23 28L28 29", ivory, 1.8)) +
    pathD("M32 27L35 35H29ZM22 41L26 36H38L42 41L32 40Z", ink)],
  a13: ["moss", dot(32, 32, 22, gold) + dot(32, 32, 18, "#275449") +
    line("M24 17V47M32 14V50M40 17V47") +
    line("M15 26H23M15 38H23", ivory, 3) + dot(32, 32, 5, ink) + dot(32, 32, 3, gold)],
  a14: ["amber", pathD("M11 16H37Q32 20 37 25Q32 30 37 35Q32 40 37 47H11Z") +
    line("M17 23H29M17 30H26M17 37H30") + dot(43, 21, 3, gold) +
    pathD("M44 28L53 31L49 39L41 35ZM39 44L45 42L47 49L40 51Z", gold)],
  a15: ["sea", pathD("M10 36Q12 21 29 21T48 36L49 31Q56 28 56 36Q56 42 46 42L41 49H35L34 43H23L20 49H14L15 42Z") +
    line("M12 36H47M25 23L21 30L26 36M34 23L38 30L33 36M21 30H38") +
    dot(52, 35, 1.5, ink) + pathD("M10 14Q29 9 48 14Q29 22 10 14Z", gold)],
  a16: ["sky", pathD("M12 12H39L50 23V52H12Z") +
    pathD("M38 12V24H50Z", gold) + line("M24 26C24 16 41 19 37 28Q36 30 31 33V36", ink, 4) +
    dot(31, 43, 2.5, ink)],
  a17: ["sea", mirror(pathD("M10 29Q22 28 31 37V51Q23 44 10 45Z")) +
    pathD("M15 22Q27 22 31 33L15 26ZM49 22Q37 22 33 33L49 26Z", gold) +
    pathD("M32 30Q20 21 23 10Q35 16 32 30ZM35 26Q36 16 45 12Q44 21 35 26Z")],
  a18: ["rose", pathD("M11 12H47V42H28L17 52V42H11Z") +
    line("M18 21H37M18 28H30M18 35H25") +
    line("M31 47L51 23", ink, 10) + line("M32 46L51 23", gold, 6) +
    pathD("M29 45L34 49L26 53Z")],
  s01: ["sea", pathD("M15 49V28A17 17 0 0 1 49 28V50L40 44L32 51L24 44Z") +
    dot(26, 28, 3, ink) + dot(38, 28, 3, ink) + dot(32, 36, 3, ink) +
    line("M10 26V38M54 26V38", gold, 3)],
  s02: ["night", moon + star(42, 22, 10) + star(52, 14, 4) + star(31, 31, 4)],
  s03: ["amber", pathD("M18 14H46Q46 25 36 32Q46 39 46 50H18Q18 39 28 32Q18 25 18 14Z") +
    pathD("M22 18H42Q40 25 32 30Q24 25 22 18ZM22 46Q24 39 32 34Q40 39 42 46Z", ink) +
    pathD("M25 23H39L32 29ZM23 46L32 40L41 46Z", gold) + line("M15 12H49M15 52H49", gold, 4)],
  s04: ["sea", line("M16 23A18 18 0 1 1 14 38", ivory, 4) +
    pathD("M10 12L27 27L10 29Z", gold) + line("M32 22V33L39 37", gold, 3.5)],
  s05: ["ruby", mirror(line("M28 29L19 22L17 11M27 33L14 29L10 21M28 36L14 40L10 48M27 39L20 46L19 54", ivory, 3)) +
    dot(32, 24, 10, ivory) + dot(32, 37, 8, gold) + pathD("M28 19H36L28 29H36Z", ink) +
    mirror(line("M30 43L27 48", gold, 3))],
  s06: ["ruby", pathD("M32 9C31 15 16 28 16 37A16 16 0 0 0 48 37C48 28 33 15 32 9Z") +
    pathD("M19 36Q25 32 32 36T45 36A13 13 0 0 1 19 36Z", "#bd3732") +
    line("M23 39Q24 44 29 45", gold) + star(45, 17, 7)],
  s07: ["night", pathD("M15 47V27A17 17 0 0 1 49 27V47Z") +
    line("M12 51H52", gold, 4) + line("M21 39V28H24A3 3 0 0 1 24 34H21M24 34L28 39M32 28V39M37 39V28H40A3 3 0 0 1 40 34H37") +
    pathD("M30 14H34V17H37V20H34V24H30V20H27V17H30Z", ink)],
  s08: ["sky", line("M32 32C4 -7 4 71 32 32S60 71 32 32", ivory, 4) +
    star(32, 15, 6) + star(32, 49, 6)],
  s09: ["moss", pathD("M34 10A17 17 0 1 0 50 31A16 16 0 0 1 34 10Z") +
    star(43, 19, 7) + pathD("M32 53Q16 54 11 39Q28 39 32 53ZM34 53Q37 40 53 39Q48 53 34 53Z", gold)],
  s10: ["ruby", pathD("M16 11L25 16L32 8L39 16L48 11L45 21H19Z", gold) +
    line("M20 24H44", gold, 2) +
    line("M28 43C29 56 52 56 52 40Q52 33 49 32", ivory, 3.5) +
    pathD("M51 31Q43 24 43 37L47 33L50 35Z", gold) +
    line("M27 38L17 34M29 38L37 33M25 39L17 39L13 42M25 43L19 44L16 48M34 40L39 39L42 41M33 44L38 45L40 47", ivory, 2.5) +
    pathD("M19 34Q8 38 11 25L15 31L20 27ZM35 35Q29 34 31 27L35 31L40 26Q42 33 35 35ZM28 32C20 32 21 47 28 48C35 47 36 32 28 32Z") +
    line("M25 40H31M26 44H30", "#762835", 1.6)],
  s11: ["night", pathD("M10 50V26H15V31H20V26H24V39H40V26H44V31H49V26H54V50Z") +
    pathD("M27 50V46A5 5 0 0 1 37 46V50Z", ink) +
    pathD("M31 9Q41 16 38 22L43 19Q43 30 32 35Q20 30 25 18L29 23Q33 17 31 9Z", gold) +
    line("M17 37V42M47 37V42")],
  s12: ["ruby", pathD("M13 15Q32 6 51 15V20H13ZM16 22H48V44H16Z") +
    pathD("M20 24H30V33H20ZM34 24H44V33H34Z", ink) +
    line("M22 45L15 53M42 45L49 53M21 50H43", gold, 3) + dot(32, 39, 5, ink) +
    dot(32, 39, 3, gold) + dot(21, 39, 2, ink) + dot(43, 39, 2, ink)],
  s13: ["sky", line("M32 11L54 50H10Z", ivory, 3.4) +
    dot(32, 37, 12, gold) + dot(32, 37, 9, ink) + line("M32 12V50", ivory, 3)],
  s14: ["amber", pathD("M32 9Q45 20 41 28L47 23Q55 39 36 43Q47 37 32 26Q33 32 27 35L29 43Q13 39 20 22L24 28Q33 19 32 9Z", gold) +
    mirror(pathD("M11 40Q22 40 31 46V53Q22 48 11 48Z"))],
  s15: ["night", mirror(pathD("M12 11L20 14L46 42L41 47L15 20Z") +
    line("M35 49L49 35M44 44L52 52", gold, 4)) + dot(32, 32, 5, ink) + star(32, 32, 6)],
  s16: ["amber", dot(27, 27, 17) + dot(27, 27, 13, ink) +
    line("M39 39L51 51", gold, 7) + line("M19 28Q20 19 29 19", ivory, 3) +
    dot(30, 32, 2, gold) + dot(34, 27, 1.5, gold)],
  s17: ["sky", pathD("M13 19L45 51Q9 55 13 19Z") +
    line("M24 40L38 26M24 47L18 53H39", ivory, 3) + dot(38, 26, 4, gold) +
    line("M36 17Q47 17 47 28M36 10Q54 10 54 28", gold, 3)],
  s18: ["sea", line("M17 39C5 22 45 12 51 28S26 48 24 35S45 26 37 36", ivory, 3) +
    dot(32, 32, 5, gold) + star(18, 15, 6) + star(46, 48, 7) + dot(12, 47, 2, gold)],
  s20: ["ruby", pathD("M29 10A22 22 0 0 0 11 40L29 30Z") +
    pathD("M35 10A22 22 0 0 1 53 40L35 30Z", gold) +
    pathD("M14 45Q32 63 50 45L32 35Z", "#83d9d4") + star(32, 32, 7)],
  s21: ["moss", mirror(pathD("M29 27Q6 21 12 41Q20 47 29 31Z") +
    line("M30 23L24 14M22 47L18 51", gold, 2.5)) +
    dot(32, 24, 5) + pathD("M27 31H37Q42 47 32 51Q22 47 27 31Z", gold) +
    line("M26 36H38") + dot(32, 45, 3, "#fffad1")],
  s22: ["rose", pathD("M10 33Q10 19 25 19H39Q54 19 54 33V43Q54 53 44 50L43 45Q49 47 48 39L42 37L38 48H30V39H23V48H15V33L10 39Z", "#ffb9bd") +
    pathD("M22 24Q22 13 36 16Q46 19 38 32Q25 44 22 24Z", ivory) +
    dot(45, 28, 2, ink) + pathD("M39 34Q41 43 47 42L44 34Z")]
};

function render([palette, artwork]) {
  const [light, dark] = palettes[palette];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="field" x2=".45" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
    <linearGradient id="edge" x2=".5" y2="1"><stop stop-color="#ffe2a3"/><stop offset=".58" stop-color="#ac7540"/><stop offset="1" stop-color="#efc177"/></linearGradient>
  </defs>
  <rect x="1" y="1" width="62" height="62" rx="14" fill="url(#field)" stroke="#172430" stroke-width="1.5"/>
  <rect x="4" y="4" width="56" height="56" rx="11" fill="none" stroke="url(#edge)" stroke-width="1.5"/>
  <g stroke-linecap="round" stroke-linejoin="round">${artwork}</g>
</svg>\n`;
}

const destination = path.join(__dirname, "..", "public", "achievements");
fs.mkdirSync(destination, { recursive: true });
for (const [id, icon] of Object.entries(icons)) {
  fs.writeFileSync(path.join(destination, id + ".svg"), render(icon));
}

