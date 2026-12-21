const fs = require("node:fs/promises");
const { XMLParser } = require("fast-xml-parser");
const JSZip = require("jszip");
const { detectAndDecode } = require("./parsers");

const types = ["unknown", "original", "fanfic", "translation"];
const genreMap = {
  sf: "Фантастика", sf_fantasy: "Фэнтези", sf_fantasy_city: "Городское фэнтези",
  sf_space: "Космическая фантастика", sf_detective: "Детектив", sf_horror: "Ужасы",
  det: "Детектив", det_classic: "Детектив", det_police: "Детектив",
  love: "Романтика", love_contemporary: "Романтика", adv: "Приключения",
  prose: "Проза", thriller: "Триллер", horror: "Ужасы", fanfiction: "Фанфик"
};
const text = v => typeof v === "string" || typeof v === "number" ? String(v) :
  Array.isArray(v) ? text(v[0]) : v && typeof v === "object" ? text(v["#text"]) : "";
const list = v => (Array.isArray(v) ? v : v == null ? [] : [v]).map(text).filter(Boolean);
const clean = v => text(v).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const norm = v => clean(v).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function classify(tags) {
  const genres = [...new Set(tags.map(t => (genreMap[t.toLowerCase()] || clean(t)).slice(0, 80)).filter(Boolean))].slice(0, 20);
  const fanfic = tags.some(t => /fan.?fic|фанфик|фанф[ие]к|fanfics/i.test(t));
  return { type: fanfic ? "fanfic" : "unknown", genres };
}
function subjectGenres(tags) {
  const patterns = [
    [/science fiction|sci.?fi|научн.*фантаст/i, "Фантастика"],
    [/fantasy|фэнтези/i, "Фэнтези"], [/detective|mystery|детектив/i, "Детектив"],
    [/horror|ужас/i, "Ужасы"], [/thriller|триллер/i, "Триллер"],
    [/romance|романтик/i, "Романтика"], [/adventure|приключени/i, "Приключения"],
    [/historical fiction|историческ/i, "Историческая проза"], [/fan.?fic|фанфик/i, "Фанфик"]
  ];
  return [...new Set(tags.flatMap(t => patterns.filter(([re]) => re.test(t)).map(([, name]) => name)))];
}
function validateCatalog(value) {
  if (!value || !types.includes(value.type) || !Array.isArray(value.genres) || value.genres.length > 20 ||
      value.genres.some(g => typeof g !== "string" || !g.trim() || g.length > 80))
    throw new Error("Проверьте тип и жанры книги.");
  return { type: value.type, genres: [...new Set(value.genres.map(g => g.trim()))],
    source: ["file", "manual", "google", "openlibrary", "wikidata"].includes(value.source) ? value.source : "manual",
    sourceId: typeof value.sourceId === "string" ? value.sourceId.slice(0, 200) : "" };
}

async function fileMetadata(file, format) {
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, textNodeName: "#text" });
  let info = {}, tags = [];
  if (format === "fb2") {
    const handle = await fs.open(file, "r");
    let bytes;
    try {
      const buffer = Buffer.alloc(1024 * 1024);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      bytes = buffer.subarray(0, bytesRead);
    } finally { await handle.close(); }
    const match = detectAndDecode(bytes).match(/<title-info(?:\s[^>]*)?>[\s\S]*?<\/title-info>/i);
    if (match) {
      info = parser.parse(match[0])["title-info"] || {};
      tags = list(info.genre);
    }
  } else if (format === "epub") {
    const zip = await JSZip.loadAsync(await fs.readFile(file));
    const container = zip.file("META-INF/container.xml");
    if (container) {
      const c = parser.parse(await container.async("string"));
      const root = c.container?.rootfiles?.rootfile;
      const entry = Array.isArray(root) ? root[0] : root;
      const opf = entry?.["@_full-path"];
      if (typeof opf === "string" && !opf.includes("..") && zip.file(opf)) {
        const pkg = parser.parse(await zip.file(opf).async("string"));
        info = (pkg.package || pkg.Package)?.metadata || {};
        tags = list(info.subject);
      }
    }
  }
  const authors = format === "fb2"
    ? (Array.isArray(info.author) ? info.author : info.author ? [info.author] : []).map(a =>
      [clean(a?.["first-name"]), clean(a?.["middle-name"]), clean(a?.["last-name"])].filter(Boolean).join(" ") || clean(a?.nickname))
    : list(info.creator);
  return { title: clean(info["book-title"] || info.title), author: authors.filter(Boolean).join(", "), tags, ...classify(tags) };
}

function similarity(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = new Set(a.split(" ")), y = new Set(b.split(" "));
  return 2 * [...x].filter(w => y.has(w)).length / (x.size + y.size);
}
async function json(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "AlexandriaLib/1.0", Accept: "application/json" } });
  if (!response.ok) throw new Error("Каталог недоступен");
  return response.json();
}
const url = (base, params) => base + "?" + new URLSearchParams(params);
function validCoverRef(source, ref) {
  const value = String(ref || "");
  if (source === "google") return /^[A-Za-z0-9_-]{1,100}$/.test(value);
  if (source === "openlibrary") return /^[1-9]\d{0,11}$/.test(value);
  if (source === "wikidata") return value.length <= 240 && /^[^\/\\\x00-\x1f]+\.(jpe?g|png|webp|gif)$/i.test(value);
  return false;
}
function candidate(source, sourceId, title, author, tags, description = "", year = null, coverRef = "") {
  return { source, sourceId: String(sourceId || ""), coverRef: validCoverRef(source, coverRef) ? String(coverRef) : "", title: clean(title).slice(0, 300),
    author: clean(author).slice(0, 200), ...classify(tags.map(clean).filter(Boolean)),
    description: clean(description).slice(0, 2000), year: Number(String(year || "").match(/^\d{4}/)?.[0]) || null };
}
async function google(book) {
  const q = "intitle:" + book.title + (knownAuthor(book.author) ? " inauthor:" + book.author : "");
  const params = { q, maxResults: "5", printType: "books" };
  if (process.env.GOOGLE_BOOKS_API_KEY) params.key = process.env.GOOGLE_BOOKS_API_KEY;
  const data = await json(url("https://www.googleapis.com/books/v1/volumes", params));
  return (data.items || []).map(x => {
    const v = x.volumeInfo || {};
    return candidate("google", x.id, v.title, (v.authors || []).join(", "), subjectGenres(v.categories || []), v.description, v.publishedDate, x.id);
  });
}
async function openlibrary(book) {
  const params = { title: book.title, limit: "5", fields: "key,title,author_name,subject,first_publish_year,cover_i" };
  if (knownAuthor(book.author)) params.author = book.author;
  const data = await json(url("https://openlibrary.org/search.json", params));
  return (data.docs || []).map(v => candidate("openlibrary", v.key, v.title, (v.author_name || []).join(", "),
    subjectGenres(v.subject || []), "", v.first_publish_year, v.cover_i));
}
function knownAuthor(author) { return !!norm(author) && norm(author) !== "неизвестный автор"; }
const bookTypes = new Set(["Q571", "Q7725634", "Q8261", "Q1347298", "Q2552040", "Q142211692"]);
const screenTypes = new Set(["Q11424", "Q5398426", "Q15416", "Q24862", "Q506240", "Q7889"]);
const values = (e, prop) => (e?.claims?.[prop] || [])
  .filter(c => c.rank !== "deprecated").map(c => c.mainsnak?.datavalue?.value).filter(Boolean);
const itemIds = (e, prop) => values(e, prop).map(v => v?.id).filter(v => /^Q\d+$/.test(v));
async function wikidata(book) {
  const base = "https://www.wikidata.org/w/api.php";
  let search = await json(url(base, { action: "wbsearchentities", search: book.title, language: "ru", limit: "20", format: "json" }));
  if (!search.search?.length)
    search = await json(url(base, { action: "wbsearchentities", search: book.title, language: "en", limit: "20", format: "json" }));
  const ids = [...new Set((search.search || []).map(x => x.id).filter(x => /^Q\d+$/.test(x)))];
  if (!ids.length) return [];
  const get = async keys => {
    const result = {};
    for (let i = 0; i < keys.length; i += 50) {
      const data = await json(url(base, { action: "wbgetentities", ids: keys.slice(i, i + 50).join("|"),
        languages: "ru|en", props: "labels|descriptions|claims", format: "json" }));
      Object.assign(result, data.entities || {});
    }
    return result;
  };
  const entities = await get(ids);
  const types = [...new Set(Object.values(entities).flatMap(e => [...itemIds(e, "P31"), ...itemIds(e, "P7937")]))];
  const parents = new Map(), seen = new Set();
  let frontier = types;
  for (let depth = 0; depth < 5 && frontier.length && seen.size < 250; depth++) {
    const batch = frontier.filter(t => !seen.has(t) && !bookTypes.has(t) && !screenTypes.has(t)).slice(0, 250 - seen.size);
    if (!batch.length) break;
    batch.forEach(t => seen.add(t));
    const data = await get(batch);
    frontier = [];
    for (const id of batch) {
      const supers = itemIds(data[id], "P279");
      parents.set(id, supers); frontier.push(...supers);
    }
    frontier = [...new Set(frontier)];
  }
  function ancestry(initial) {
    const found = new Set(), queue = [...initial];
    while (queue.length) {
      const id = queue.pop();
      if (found.has(id)) continue;
      found.add(id); queue.push(...(parents.get(id) || []));
    }
    return found;
  }
  const works = Object.values(entities).filter(e => {
    const kinds = ancestry([...itemIds(e, "P31"), ...itemIds(e, "P7937")]);
    if ([...kinds].some(t => screenTypes.has(t))) return false;
    return [...kinds].some(t => bookTypes.has(t));
  });
  const refs = [...new Set(works.flatMap(e => [...itemIds(e, "P50"), ...itemIds(e, "P136")]))];
  const labels = refs.length ? await get(refs) : {};
  const label = id => labels[id]?.labels?.ru?.value || labels[id]?.labels?.en?.value || "";
  return works.map(e => {
    const authors = [...new Set([...itemIds(e, "P50").map(label), ...values(e, "P2093").map(clean)].filter(Boolean))];
    return candidate("wikidata", e.id, e.labels?.ru?.value || e.labels?.en?.value,
      authors.join(", "), values(e, "P136").map(v => label(v.id)).filter(Boolean), e.descriptions?.ru?.value || "",
      values(e, "P577")[0]?.time?.match(/^\+(\d{4})/)?.[1], values(e, "P18")[0]);
  });
}
async function recognize(book, file) {
  let local = null;
  try { local = await fileMetadata(file, book.format); } catch (_) {}
  const results = await Promise.allSettled([google(book), openlibrary(book), wikidata(book)]);
  const sources = ["google", "openlibrary", "wikidata"];
  const candidates = results.flatMap(r => r.status === "fulfilled" ? r.value : [])
    .map(c => ({ ...c, score: similarity(book.title, c.title) * 0.75 +
      (knownAuthor(book.author) ? similarity(book.author, c.author) * 0.25 : 0.15) }))
    .filter(c => c.score >= 0.45).sort((a, b) => b.score - a.score);
  return { local, candidates, unavailable: sources.filter((_, i) => results[i].status === "rejected") };
}
async function catalogCover(source, ref) {
  if (!validCoverRef(source, ref)) throw new Error("Некорректная обложка");
  let target = source === "google"
    ? "https://books.google.com/books/content?id=" + encodeURIComponent(ref) + "&printsec=frontcover&img=1&zoom=1"
    : source === "openlibrary"
      ? "https://covers.openlibrary.org/b/id/" + ref + "-M.jpg?default=false"
      : "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(ref) + "?width=320";
  const hosts = new Set(["books.google.com", "books.googleusercontent.com", "covers.openlibrary.org",
    "commons.wikimedia.org", "upload.wikimedia.org", "openlibrary.org"]);
  const signal = AbortSignal.timeout(10000);
  for (let i = 0; i < 5; i++) {
    const url = new URL(target);
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.port || url.username || url.password)
      throw new Error("Недопустимый адрес обложки");
    const response = await fetch(url, { signal, redirect: "manual", headers: { "User-Agent": "AlexandriaLib/1.0" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Обложка недоступна");
      target = new URL(location, url).href;
      continue;
    }
    const type = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!response.ok || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(type)) {
      await response.body?.cancel();
      throw new Error("Обложка недоступна");
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 3 * 1024 * 1024) throw new Error("Обложка слишком большая");
      chunks.push(Buffer.from(chunk));
    }
    if (!size) throw new Error("Обложка недоступна");
    return { type, data: Buffer.concat(chunks) };
  }
  throw new Error("Обложка недоступна");
}
module.exports = { fileMetadata, validateCatalog, recognize, catalogCover, types };
