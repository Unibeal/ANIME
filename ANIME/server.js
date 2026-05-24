/**
 * API SERVEUR — Railway
 * Sert le catalogue et résout les liens Sibnet
 */

import express from "express";
import fs from "fs/promises";
import path from "path";
import NodeCache from "node-cache";

const app = express();
const cache = new NodeCache({ stdTTL: 1800 });
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.resolve("public/data/catalogue.json");

app.use(express.json());
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  next();
});
app.use(express.static("public"));

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
  Referer: "https://video.sibnet.ru/",
};

// ── CHARGER CATALOGUE ─────────────────────────────────────────────────────────
async function getCatalogue() {
  const cached = cache.get("catalogue");
  if (cached) return cached;
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const data = JSON.parse(raw);
    cache.set("catalogue", data);
    return data;
  } catch {
    return {};
  }
}

// ── RESOLVER SIBNET → MP4 ─────────────────────────────────────────────────────
async function resolveSibnet(videoId) {
  const key = `sibnet_${videoId}`;
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const res = await fetch(`https://video.sibnet.ru/shell.php?videoid=${videoId}`, { headers: HEADERS });
    const html = await res.text();

    // Sibnet met le MP4 dans player.src([{src:"..."}])
    let src = null;
    const patterns = [
      /player\.src\(\[.*?"src"\s*:\s*"([^"]+)"/s,
      /"src"\s*:\s*"(https?:\/\/[^"]+\.mp4[^"]*)"/,
      /source\s+src="([^"]+\.mp4[^"]*)"/,
    ];

    for (const p of patterns) {
      const m = html.match(p);
      if (m) { src = m[1].startsWith("//") ? "https:" + m[1] : m[1]; break; }
    }

    if (src) cache.set(key, src, 3600);
    return src;
  } catch {
    return null;
  }
}

// ── ROUTES ────────────────────────────────────────────────────────────────────

// Doc
app.get("/api", (req, res) => res.json({
  name: "Anime Sibnet API",
  endpoints: {
    "GET /api/catalogue": "Tous les animes",
    "GET /api/anime/:slug": "Détail d'un anime",
    "GET /api/anime/:slug/episodes/:lang": "Épisodes VF ou VOSTFR",
    "GET /api/resolve/:videoId": "Résout un videoId Sibnet → MP4",
    "GET /api/search?q=naruto": "Recherche dans le catalogue",
    "GET /api/stats": "Statistiques du catalogue",
  }
}));

// Catalogue complet
app.get("/api/catalogue", async (req, res) => {
  const cat = await getCatalogue();
  const list = Object.values(cat).map(a => ({
    slug: a.slug,
    title: a.title,
    image: a.image,
    totalEpisodes: a.totalEpisodes,
    vfCount: Object.keys(a.episodes?.vf || {}).length,
    vostfrCount: Object.keys(a.episodes?.vostfr || {}).length,
  }));
  res.json({ total: list.length, animes: list });
});

// Recherche
app.get("/api/search", async (req, res) => {
  const q = (req.query.q || "").toLowerCase();
  if (!q) return res.status(400).json({ error: "?q= requis" });
  const cat = await getCatalogue();
  const results = Object.values(cat)
    .filter(a => a.title.toLowerCase().includes(q) || a.slug.includes(q))
    .map(a => ({ slug: a.slug, title: a.title, image: a.image, totalEpisodes: a.totalEpisodes }));
  res.json({ query: q, results });
});

// Détail anime
app.get("/api/anime/:slug", async (req, res) => {
  const cat = await getCatalogue();
  const anime = cat[req.params.slug];
  if (!anime) return res.status(404).json({ error: "Anime introuvable" });
  res.json({
    slug: anime.slug,
    title: anime.title,
    image: anime.image,
    totalEpisodes: anime.totalEpisodes,
    langs: {
      vf: Object.keys(anime.episodes?.vf || {}).length,
      vostfr: Object.keys(anime.episodes?.vostfr || {}).length,
    },
  });
});

// Épisodes par lang
app.get("/api/anime/:slug/episodes/:lang", async (req, res) => {
  const cat = await getCatalogue();
  const anime = cat[req.params.slug];
  if (!anime) return res.status(404).json({ error: "Anime introuvable" });
  const lang = req.params.lang.toLowerCase();
  const episodes = anime.episodes?.[lang] || {};
  res.json({
    slug: anime.slug,
    title: anime.title,
    lang,
    episodes: Object.values(episodes).sort((a, b) => a.episode - b.episode),
  });
});

// Épisode précis
app.get("/api/anime/:slug/episode/:lang/:ep", async (req, res) => {
  const cat = await getCatalogue();
  const anime = cat[req.params.slug];
  if (!anime) return res.status(404).json({ error: "Anime introuvable" });
  const lang = req.params.lang.toLowerCase();
  const ep = parseInt(req.params.ep);
  const epData = anime.episodes?.[lang]?.[ep];
  if (!epData) return res.status(404).json({ error: `Épisode ${ep} [${lang}] introuvable` });
  res.json(epData);
});

// Résoudre Sibnet → MP4 direct
app.get("/api/resolve/:videoId", async (req, res) => {
  const { videoId } = req.params;
  const url = await resolveSibnet(videoId);
  if (!url) return res.status(404).json({ error: "Lien non résolu" });
  res.json({ videoId, url });
});

// Stats
app.get("/api/stats", async (req, res) => {
  const cat = await getCatalogue();
  let vf = 0, vostfr = 0;
  Object.values(cat).forEach(a => {
    vf += Object.keys(a.episodes?.vf || {}).length;
    vostfr += Object.keys(a.episodes?.vostfr || {}).length;
  });
  res.json({ animes: Object.keys(cat).length, episodesVF: vf, episodesVOSTFR: vostfr, total: vf + vostfr });
});

app.listen(PORT, () => console.log(`✅ API sur http://localhost:${PORT}/api`));
