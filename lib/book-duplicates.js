const fs = require("node:fs");
const crypto = require("node:crypto");

async function fileDigest(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// Compare original files only within the current owner's library.
async function findDuplicate(file, candidates, resolveFile) {
  const size = fs.statSync(file).size;
  let digest;
  for (const book of candidates) {
    const original = resolveFile(book);
    if (!original) continue;
    let stat;
    try { stat = fs.statSync(original); } catch { continue; }
    if (!stat.isFile() || stat.size !== size) continue;
    digest ||= await fileDigest(file);
    if (await fileDigest(original) === digest) return book;
  }
  return null;
}
module.exports = { findDuplicate };
