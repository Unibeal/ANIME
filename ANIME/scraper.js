/**
 * BOT SCRAPER SIBNET
 * Cherche automatiquement tous les épisodes VF/VOSTFR sur Sibnet
 * et les sauvegarde dans /public/data/catalogue.json
 */

import fs from "fs/promises";
import path from "path";

const SIBNET_SEARCH = "https://video.sibnet.ru/search.php";
const DATA_FILE = path.resolve("public/data/catalogue.json");
const LOG_FILE = path.resolve("bot/bot.log");

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
  "Accept-Language": "fr-FR,fr;q=0.9,ru;q=0.8",
  Referer: "https://video.sibnet.ru/",
};

// ── Liste des animes à surveiller ─────────────────────────────────────────────
// Ajoute ici tous les animes que tu veux
const ANIME_LIST = [
  { slug: "one-piece",            title: "One Piece",            totalEp: 1122 },
  { slug: "naruto-shippuden",     title: "Naruto Shippuden",     totalEp: 500  },
  { slug: "dragon-ball-super",    title: "Dragon Ball Super",    totalEp: 131  },
  { slug: "bleach",               title: "Bleach",               totalEp: 366  },
  { slug: "fairy-tail",           title: "Fairy Tail",           totalEp: 328  },
  { slug: "attack-on-titan",      title: "Attack on Titan",      totalEp: 94   },
  { slug: "demon-slayer",         title: "Demon Slayer",         totalEp: 44   },
  { slug: "jujutsu-kaisen",       title: "Jujutsu Kaisen",       totalEp: 47   },
  { slug: "hunter-x-hunter",      title: "Hunter x Hunter",      totalEp: 148  },
  { slug: "my-hero-academia",     title: "My Hero Academia",     totalEp: 138  },
  { slug: "black-clover",         title: "Black Clover",         totalEp: 170  },
  { slug: "sword-art-online",     title: "Sword Art Online",     totalEp: 100  },
  { slug: "re-zero",              title: "Re:Zero",              totalEp: 50   },
  { slug: "death-note",           title: "Death Note",           totalEp: 37   },
  { slug: "fullmetal-alchemist",  title: "Fullmetal Alchemist Brotherhood", totalEp: 64 },
  { slug: "overlord",             title: "Overlord",             totalEp: 52   },
  { slug: "sword-art-online",     title: "Sword Art Online",     totalEp: 100  },
  { slug: "solo-leveling",        title: "Solo Leveling",        totalEp: 24   },
  { slug: "mushoku-tensei",       title: "Mushoku Tensei",       totalEp: 46   },
  { slug: "vinland-saga",         title: "Vinland Saga",         totalEp: 48   },
];

const LANGS = ["vostfr", "vf"];

// ── UTILS ─────────────────────────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  await fs.appendFile(LOG_FILE, line + "\n").catch(() => {});
}

async function fetchHTML(url, params = {}) {
  const u = new URL(url);
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u.toString(), { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// ── SIBNET SEARCH ─────────────────────────────────────────────────────────────
/**
 * Recherche un épisode sur Sibnet
 * @param {string} animeName - Nom de l'anime
 * @param {number} episode   - Numéro d'épisode
 * @param {string} lang      - "vostfr" ou "vf"
 * @returns {Array} resultats [{ id, title, embedUrl, thumbUrl }]
 */
async function searchSibnet(animeName, episode, lang) {
  const query = `${animeName} ${episode} ${lang}`;
  let html;
  try {
    html = await fetchHTML(SIBNET_SEARCH, {
      text: query,
      duration: 3, // durée min (évite les extraits courts)
    });
  } catch (e) {
    await log(`  ⚠ Sibnet inaccessible: ${e.message}`);
    return [];
  }

  const results = [];

  // Extraire les IDs vidéos Sibnet depuis les balises <a href="/video...">
  const linkRegex = /href="\/video(\d+)-[^"]+"/g;
  const titleRegex = /<a[^>]+href="\/video\d+[^"]*"[^>]*>([^<]{5,80})<\/a>/g;
  const thumbRegex = /src="(\/\/video\.sibnet\.ru\/images\/video\/\d+[^"]+)"/g;

  const ids = [];
  let m;
  while ((m = linkRegex.exec(html)) !== null) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }

  // On garde les 3 premiers résultats pertinents
  ids.slice(0, 3).forEach(id => {
    results.push({
      id,
      embedUrl: `https://video.sibnet.ru/shell.php?videoid=${id}`,
      directUrl: null, // sera résolu à la demande
    });
  });

  return results;
}

// ── SIBNET RESOLVER ───────────────────────────────────────────────────────────
/**
 * Extrait le vrai lien MP4 depuis une page embed Sibnet
 */
async function resolveSibnet(videoId) {
  try {
    const html = await fetchHTML(`https://video.sibnet.ru/shell.php?videoid=${videoId}`);

    // Sibnet stocke le lien dans player.src([{src: "..."}])
    const m = html.match(/player\.src\(\[.*?"src"\s*:\s*"([^"]+)"/s)
           || html.match(/source\s+src="([^"]+\.mp4[^"]*)"/)
           || html.match(/"file"\s*:\s*"([^"]+\.mp4[^"]*)"/);

    if (m) {
      const src = m[1].startsWith("//") ? "https:" + m[1] : m[1];
      return src;
    }
  } catch (e) {
    // ignore
  }
  return null;
}

// ── CHARGER / SAUVEGARDER CATALOGUE ──────────────────────────────────────────
async function loadCatalogue() {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function saveCatalogue(data) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

// ── BOT PRINCIPAL ─────────────────────────────────────────────────────────────
async function runBot() {
  await log("🤖 Bot démarré");
  const catalogue = await loadCatalogue();
  let totalAdded = 0;

  for (const anime of ANIME_LIST) {
    await log(`\n📺 Traitement: ${anime.title}`);

    if (!catalogue[anime.slug]) {
      catalogue[anime.slug] = {
        title: anime.title,
        slug: anime.slug,
        totalEpisodes: anime.totalEp,
        image: `https://cdn.myanimelist.net/images/anime/search.jpg`,
        episodes: {},
      };
    }

    const animeData = catalogue[anime.slug];

    for (const lang of LANGS) {
      if (!animeData.episodes[lang]) animeData.episodes[lang] = {};

      // On cherche les épisodes manquants uniquement
      for (let ep = 1; ep <= anime.totalEp; ep++) {
        if (animeData.episodes[lang][ep]) continue; // déjà trouvé

        await log(`  🔍 ${anime.title} ep.${ep} [${lang.toUpperCase()}]`);

        const results = await searchSibnet(anime.title, ep, lang);

        if (results.length > 0) {
          animeData.episodes[lang][ep] = {
            episode: ep,
            sources: results.map(r => ({
              name: "Sibnet",
              embedUrl: r.embedUrl,
              videoId: r.id,
            })),
            foundAt: new Date().toISOString(),
          };
          totalAdded++;
          await log(`    ✅ Trouvé: ${results.length} source(s)`);
        } else {
          await log(`    ❌ Pas trouvé`);
        }

        // Pause entre requêtes pour ne pas se faire bloquer
        await sleep(1500);
      }

      // Sauvegarder après chaque anime/lang
      catalogue[anime.slug] = animeData;
      await saveCatalogue(catalogue);
    }

    await log(`  💾 Sauvegardé: ${anime.title}`);
    await sleep(3000); // pause entre animes
  }

  await log(`\n✅ Bot terminé — ${totalAdded} épisodes ajoutés`);
  return totalAdded;
}

// ── MODE CRON (met à jour uniquement les nouveaux épisodes) ──────────────────
async function runCron() {
  await log("⏰ Cron: vérification des nouveaux épisodes");
  const catalogue = await loadCatalogue();
  let added = 0;

  for (const anime of ANIME_LIST) {
    const animeData = catalogue[anime.slug];
    if (!animeData) continue;

    for (const lang of LANGS) {
      const episodes = animeData.episodes?.[lang] || {};
      const found = Object.keys(episodes).length;

      // Chercher les 5 derniers épisodes pour détecter les nouveautés
      for (let ep = Math.max(1, anime.totalEp - 5); ep <= anime.totalEp; ep++) {
        if (episodes[ep]) continue;

        const results = await searchSibnet(anime.title, ep, lang);
        if (results.length > 0) {
          if (!animeData.episodes[lang]) animeData.episodes[lang] = {};
          animeData.episodes[lang][ep] = {
            episode: ep,
            sources: results.map(r => ({ name: "Sibnet", embedUrl: r.embedUrl, videoId: r.id })),
            foundAt: new Date().toISOString(),
          };
          added++;
          await log(`  ✅ Nouveau: ${anime.title} ep.${ep} [${lang.toUpperCase()}]`);
        }
        await sleep(1000);
      }
    }

    catalogue[anime.slug] = animeData;
    await saveCatalogue(catalogue);
  }

  await log(`⏰ Cron terminé — ${added} nouveaux épisodes`);
}

// ── POINT D'ENTRÉE ─────────────────────────────────────────────────────────────
const mode = process.argv[2];
if (mode === "cron") {
  runCron().catch(console.error);
} else {
  runBot().catch(console.error);
}

export { runBot, runCron, searchSibnet, resolveSibnet };
