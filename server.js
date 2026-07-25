const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8765);
const ROOT = __dirname;
const LIVE_NATION_URL = "https://www.livenation.my/";
const GANKER_URL = "https://gankerguild.com/";
const STUDY_MALAYSIA_URL = "https://studymalaysia.com/events/";
const NOTTINGHAM_RSS_URL = "https://www.nottingham.edu.my/Study/Events/index.aspx?Calendar_List_SyndicationType=1";
const LOCATIONS = [
  ["Kuala Lumpur", ["kuala lumpur", "kuala-lumpur", "bukit jalil", "bukit-jalil", "stadium merdeka", "stadium-merdeka", "mega star arena"]],
  ["Selangor", ["selangor", "shah alam", "petaling jaya", "subang", "sepang", "sunway"]],
  ["Johor", ["johor", "johor bahru", "iskandar puteri"]],
  ["Kedah", ["kedah", "alor setar", "langkawi"]],
  ["Kelantan", ["kelantan", "kota bharu"]],
  ["Labuan", ["labuan"]],
  ["Melaka", ["melaka", "malacca"]],
  ["Negeri Sembilan", ["negeri sembilan", "seremban"]],
  ["Pahang", ["pahang", "kuantan", "genting"]],
  ["Penang", ["penang", "pulau pinang", "george town", "georgetown"]],
  ["Perak", ["perak", "ipoh"]],
  ["Perlis", ["perlis", "kangar"]],
  ["Putrajaya", ["putrajaya"]],
  ["Sabah", ["sabah", "kota kinabalu"]],
  ["Sarawak", ["sarawak", "kuching", "miri"]],
  ["Terengganu", ["terengganu", "kuala terengganu"]]
];

let cache = {
  timestamp: 0,
  events: [],
  error: null
};

function decodeHtml(value = "") {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, "\"")
    .replace(/&nbsp;/g, " ")
    .replace(/&rsquo;/g, "'")
    .replace(/&ldquo;/g, "\"")
    .replace(/&rdquo;/g, "\"")
    .replace(/&ndash;/g, "-")
    .replace(/&mdash;/g, "-")
    .replace(/&#x2013;/g, "-")
    .replace(/&#x2014;/g, "-")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function categoryFromTitle(title) {
  const lower = title.toLowerCase();
  if (lower.includes("tour") || lower.includes("live") || lower.includes("concert")) return "Concert";
  if (lower.includes("expo") || lower.includes("show")) return "Expo";
  if (lower.includes("sport") || lower.includes("run")) return "Sports";
  return "Entertainment";
}

function categoryFromEducationTitle(title) {
  const lower = title.toLowerCase();
  if (lower.includes("open day") || lower.includes("campus visit")) return "Campus";
  return "Education";
}

function dateFromText(text) {
  const clean = decodeHtml(text).replace(/\s+/g, " ");
  const patterns = [
    /\b\d{1,2}\s*-\s*\d{1,2}\s+[A-Z]{3,9}\s+\d{4}\b/i,
    /\b\d{1,2}\s+[A-Z]{3,9}\s*-\s*\d{1,2}\s+[A-Z]{3,9}\s+\d{4}\b/i,
    /\b\d{1,2}\s+[A-Z]{3,9}\s+\d{4}\b/i,
    /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+[A-Z][a-z]{2,8}\s+\d{1,2}[^<]*/i
  ];
  const match = patterns.map((pattern) => clean.match(pattern)).find(Boolean);
  return match ? match[0].trim() : "Semak laman rasmi";
}

function fetchText(url) {
  return fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 EventLinkMalaysia/1.0",
      "Accept-Language": "en-MY,en;q=0.9,ms;q=0.8"
    }
  }).then((response) => {
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    return response.text();
  });
}

function inferLocation(...parts) {
  const text = parts.join(" ").toLowerCase();
  const found = LOCATIONS.find(([, aliases]) => aliases.some((alias) => text.includes(alias)));
  return found ? found[0] : "Malaysia";
}

function parseLiveNation(html) {
  const items = [...html.matchAll(/data-testid="module-content-list-item" href="([^"]+)"([\s\S]*?)(?=<\/a>)/g)];
  const seen = new Set();

  return items
    .map((match) => {
      const block = match[2];
      const title = decodeHtml((block.match(/data-testid="module-content-list-item-title">([\s\S]*?)<\/p>/) || [])[1]);
      const date = decodeHtml((block.match(/data-testid="module-content-list-item-subtitle">([\s\S]*?)<\/small>/) || [])[1]) || "Semak laman rasmi";
      const image = decodeHtml((block.match(/src="([^"]+)"/) || [])[1]);
      const href = match[1].startsWith("http") ? match[1] : new URL(match[1], LIVE_NATION_URL).toString();
      const location = inferLocation(title, date, href);

      if (!title || seen.has(href)) return null;
      seen.add(href);

      return {
        title,
        city: location,
        venue: location === "Malaysia" ? "Semak laman rasmi" : location,
        date,
        category: categoryFromTitle(title),
        price: "Semak tiket",
        source: "Live Nation Malaysia",
        url: href,
        image
      };
    })
    .filter(Boolean);
}

function parseGankerGuild(html) {
  const cards = [...html.matchAll(/<div class="listing-item">([\s\S]*?)(?=<div class="listing-item">|<\/div><\/div><\/div><\/div>)/g)];
  const seen = new Set();

  return cards
    .map((match) => {
      const block = match[1];
      const href = decodeHtml((block.match(/<a class="image" href="([^"]+)"/) || [])[1]);
      const image = decodeHtml((block.match(/data-src="([^"]+)"/) || block.match(/src="([^"]+)"/) || [])[1]);
      const rawTitle = (block.match(/alt="([^"]+)"/) || block.match(/title="([^"]+)"/) || [])[1];
      const title = decodeHtml(rawTitle);
      const location = inferLocation(title, href);

      if (!title || !href || seen.has(href)) return null;
      seen.add(href);

      return {
        title,
        city: location,
        venue: title.toLowerCase().includes("@ online") ? "Online" : location,
        date: dateFromText(title),
        category: "Esports",
        price: (title.match(/RM\s?[\d,]+/i) || ["Semak hadiah/yuran"])[0],
        source: "Ganker Guild",
        url: href,
        image
      };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function parseStudyMalaysia(html) {
  const cards = [...html.matchAll(/<div class="card shadow-sm border-0">([\s\S]*?)(?=<div class="card shadow-sm border-0">|<\/section>)/g)];
  const seen = new Set();

  return cards
    .map((match) => {
      const block = match[1];
      const hrefPart = decodeHtml((block.match(/<h5 class="card-title[^"]*"><a href="([^"]+)"/) || [])[1]);
      const title = decodeHtml((block.match(/<h5 class="card-title[^"]*"><a href="[^"]+">([\s\S]*?)<\/a>/) || [])[1]);
      const image = decodeHtml((block.match(/<img[^>]+src="([^"]+)"/) || [])[1]);
      const date = decodeHtml((block.match(/fa-calendar-check[\s\S]*?<\/i>\s*([\s\S]*?)<\/p>/) || [])[1]).replace(/\s+/g, " ");
      const locationText = decodeHtml((block.match(/fa-map-marker[\s\S]*?<\/i>\s*([\s\S]*?)<\/p>/) || [])[1]);
      const url = hrefPart ? new URL(hrefPart, STUDY_MALAYSIA_URL).toString() : "";
      const location = inferLocation(title, locationText, url);

      if (!title || !url || seen.has(url)) return null;
      seen.add(url);

      return {
        title,
        city: location,
        venue: locationText || location,
        date: date || "Semak laman rasmi",
        category: categoryFromEducationTitle(title),
        price: "Semak pendaftaran",
        source: "StudyMalaysia",
        url,
        image
      };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function parseNottinghamRss(xml) {
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];

  return items.map((match) => {
    const block = match[1];
    const title = decodeHtml((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const url = decodeHtml((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const venue = decodeHtml((block.match(/<category>([\s\S]*?)<\/category>/) || [])[1]);
    const image = decodeHtml((block.match(/<media:thumbnail url="([^"]+)"/) || [])[1]);

    return {
      title,
      city: inferLocation(title, venue, url),
      venue: venue || "University of Nottingham Malaysia",
      date: dateFromText(title),
      category: "Campus",
      price: "Semak pendaftaran",
      source: "University of Nottingham Malaysia",
      url,
      image
    };
  }).filter((event) => event.title && event.url);
}

async function fetchLiveEvents() {
  const now = Date.now();
  const fiveMinutes = 5 * 60 * 1000;

  if (cache.events.length && now - cache.timestamp < fiveMinutes) {
    return { events: cache.events, cached: true, updatedAt: cache.timestamp };
  }

  const sources = await Promise.allSettled([
    fetchText(LIVE_NATION_URL).then(parseLiveNation),
    fetchText(GANKER_URL).then(parseGankerGuild),
    fetchText(STUDY_MALAYSIA_URL).then(parseStudyMalaysia),
    fetchText(NOTTINGHAM_RSS_URL).then(parseNottinghamRss)
  ]);
  const events = sources.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const errors = sources
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason.message);

  if (!events.length) {
    throw new Error(errors.join("; ") || "No events found in source markup");
  }

  cache = {
    timestamp: now,
    events,
    error: errors.length ? errors.join("; ") : null
  };

  return { events, cached: false, updatedAt: now, errors };
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8"
  };

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500);
      res.end(error.code === "ENOENT" ? "Not found" : "Server error");
      return;
    }

    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/api/events") {
    try {
      const data = await fetchLiveEvents();
      sendJson(res, 200, {
        source: "Live Nation Malaysia, Ganker Guild, StudyMalaysia, University of Nottingham Malaysia",
        updatedAt: new Date(data.updatedAt).toISOString(),
        cached: data.cached,
        sourceCount: new Set(data.events.map((event) => event.source)).size,
        warnings: data.errors || [],
        events: data.events
      });
    } catch (error) {
      cache.error = error.message;
      sendJson(res, 502, {
        error: "Tidak dapat tarik data live sekarang.",
        details: error.message,
        cachedEvents: cache.events,
        updatedAt: cache.timestamp ? new Date(cache.timestamp).toISOString() : null
      });
    }
    return;
  }

  const safePath = path.normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  sendFile(res, filePath);
});

server.listen(PORT, () => {
  console.log(`EventLink Malaysia running at http://localhost:${PORT}`);
});
