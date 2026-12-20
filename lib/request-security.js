const net = require("node:net");

function normalizedHostname(value) {
  return String(value || "").toLowerCase().replace(/^\[|\]$/g, "");
}

function parseHost(value) {
  if (!value || /[\s/@\\?#,]/.test(value)) return null;
  try {
    const url = new URL("http://" + value);
    return { hostname: normalizedHostname(url.hostname), host: url.host.toLowerCase() };
  } catch (_) {
    return null;
  }
}

function createRequestSecurity(getAccessConfig, allowedHosts = process.env.ALLOWED_HOSTS || "") {
  const allowed = new Set(allowedHosts.split(",").map((s) => normalizedHostname(s.trim())).filter(Boolean));
  return (req, res, next) => {
    const host = parseHost(req.headers.host);
    const loopback = host && (host.hostname === "localhost" || host.hostname === "127.0.0.1" || host.hostname === "::1");
    const localOnly = getAccessConfig().localhostOnly;
    if (!host || (!loopback && (localOnly || (!net.isIP(host.hostname) && !allowed.has(host.hostname))))) {
      return res.status(403).json({ error: "Недопустимый адрес сервера" });
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.headers.origin;
      let sameOrigin = true;
      if (origin != null) {
        try {
          const url = new URL(origin);
          sameOrigin = ["http:", "https:"].includes(url.protocol) && url.host.toLowerCase() === host.host && url.origin === origin;
        } catch (_) { sameOrigin = false; }
      }
      if (!sameOrigin || req.headers["sec-fetch-site"] === "cross-site") {
        return res.status(403).json({ error: "Запрос с другого сайта запрещён" });
      }
    }
    next();
  };
}

module.exports = { createRequestSecurity };
