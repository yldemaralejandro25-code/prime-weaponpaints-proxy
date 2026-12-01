/**
 * Prime Sports — WeaponPaints HTTPS proxy
 * Corre en Railway (mismo proyecto que MySQL).
 * La web Namecheap llama aquí por HTTPS :443; este servicio habla a MySQL por red privada.
 *
 * Env:
 *   MYSQLHOST / MYSQLPORT / MYSQLUSER / MYSQLPASSWORD / MYSQLDATABASE  (Railway inyecta)
 *   PROXY_SECRET  (clave compartida con primesports.gg)
 *   PORT          (Railway)
 */
'use strict';

const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json({ limit: '64kb' }));

const PORT = Number(process.env.PORT || 3000);
const SECRET = String(process.env.PROXY_SECRET || process.env.WEAPONPAINTS_PROXY_SECRET || '').trim();

function dbConfig() {
  // Prefer private Railway host when available
  const host = process.env.MYSQLHOST || process.env.MYSQL_HOST || 'mysql.railway.internal';
  const port = Number(process.env.MYSQLPORT || process.env.MYSQL_PORT || 3306);
  const user = process.env.MYSQLUSER || process.env.MYSQL_USER || 'root';
  const password = process.env.MYSQLPASSWORD || process.env.MYSQL_PASSWORD || process.env.MYSQL_ROOT_PASSWORD || '';
  const database = process.env.MYSQLDATABASE || process.env.MYSQL_DATABASE || 'railway';
  return { host, port, user, password, database, waitForConnections: true, connectionLimit: 5 };
}

let pool = null;
function getPool() {
  if (!pool) pool = mysql.createPool(dbConfig());
  return pool;
}

function auth(req, res, next) {
  if (!SECRET) {
    return res.status(500).json({ ok: false, error: 'PROXY_SECRET no configurado en Railway' });
  }
  const h = String(req.headers['x-prime-proxy-secret'] || req.query.secret || '').trim();
  if (h !== SECRET) {
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }
  next();
}

const TEAMS = [2, 3];

app.get('/', (_req, res) => {
  res.json({ service: 'prime-weaponpaints-proxy', ok: true });
});

app.get('/health', auth, async (_req, res) => {
  try {
    const p = getPool();
    const [rows] = await p.query('SHOW TABLES');
    const names = rows.map((r) => Object.values(r)[0]);
    const need = ['wp_player_skins', 'wp_player_knife'];
    const tables = {};
    for (const t of need) tables[t] = names.includes(t);
    const ok = need.every((t) => tables[t]);
    res.json({ ok, tables, host: dbConfig().host });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/loadout', auth, async (req, res) => {
  const steamid = String(req.query.steamid || '').trim();
  if (!/^7656119\d{10}$/.test(steamid)) {
    return res.status(400).json({ ok: false, error: 'steamid inválido' });
  }
  try {
    const p = getPool();
    const [skins] = await p.query(
      'SELECT weapon_defindex, weapon_paint_id, weapon_wear, weapon_seed, weapon_team FROM wp_player_skins WHERE steamid = ?',
      [steamid]
    );
    const [knife] = await p.query(
      'SELECT knife, weapon_team FROM wp_player_knife WHERE steamid = ?',
      [steamid]
    );
    res.json({ ok: true, steamid, loadout: { skins, knife } });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/save_skin', auth, async (req, res) => {
  const steamid = String(req.body.steamid || '').trim();
  const defindex = Number(req.body.defindex || 0);
  const paintId = Number(req.body.paint_id ?? -1);
  let wear = Number(req.body.wear ?? 0.01);
  const seed = Number(req.body.seed ?? 0);
  if (!/^7656119\d{10}$/.test(steamid) || defindex <= 0 || paintId < 0) {
    return res.status(400).json({ ok: false, error: 'params inválidos' });
  }
  wear = Math.max(0, Math.min(1, wear));
  try {
    const p = getPool();
    for (const team of TEAMS) {
      if (paintId <= 0) {
        await p.query(
          'DELETE FROM wp_player_skins WHERE steamid = ? AND weapon_team = ? AND weapon_defindex = ?',
          [steamid, team, defindex]
        );
        continue;
      }
      try {
        await p.query(
          `INSERT INTO wp_player_skins
            (steamid, weapon_team, weapon_defindex, weapon_paint_id, weapon_wear, weapon_seed, weapon_nametag, weapon_stattrak, weapon_stattrak_count)
           VALUES (?, ?, ?, ?, ?, ?, '', 0, 0)
           ON DUPLICATE KEY UPDATE
             weapon_paint_id = VALUES(weapon_paint_id),
             weapon_wear = VALUES(weapon_wear),
             weapon_seed = VALUES(weapon_seed)`,
          [steamid, team, defindex, paintId, wear, seed]
        );
      } catch {
        await p.query(
          `INSERT INTO wp_player_skins
            (steamid, weapon_team, weapon_defindex, weapon_paint_id, weapon_wear, weapon_seed)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             weapon_paint_id = VALUES(weapon_paint_id),
             weapon_wear = VALUES(weapon_wear),
             weapon_seed = VALUES(weapon_seed)`,
          [steamid, team, defindex, paintId, wear, seed]
        );
      }
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/save_knife', auth, async (req, res) => {
  const steamid = String(req.body.steamid || '').trim();
  const knife = String(req.body.knife || '').trim();
  if (!/^7656119\d{10}$/.test(steamid) || !knife) {
    return res.status(400).json({ ok: false, error: 'params inválidos' });
  }
  try {
    const p = getPool();
    for (const team of TEAMS) {
      const k = knife || (team === 2 ? 'weapon_knife_t' : 'weapon_knife');
      await p.query(
        `INSERT INTO wp_player_knife (steamid, weapon_team, knife)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE knife = VALUES(knife)`,
        [steamid, team, k]
      );
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/save_gloves', auth, async (req, res) => {
  const steamid = String(req.body.steamid || '').trim();
  let defindex = Number(req.body.defindex || 0);
  const paintId = Number(req.body.paint_id ?? -1);
  // paint 0 = Default (WeaponPaints quita guantes del plugin)
  if (paintId === 0) defindex = 0;
  if (!/^7656119\d{10}$/.test(steamid) || paintId < 0 || (paintId > 0 && defindex <= 0)) {
    return res.status(400).json({ ok: false, error: 'params inválidos' });
  }
  const GLOVE_DEFS = [4725, 5027, 5030, 5031, 5032, 5033, 5034, 5035];
  try {
    const p = getPool();
    for (const team of TEAMS) {
      await p.query(
        `INSERT INTO wp_player_gloves (steamid, weapon_team, weapon_defindex)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE weapon_defindex = VALUES(weapon_defindex)`,
        [steamid, team, defindex]
      );
      if (paintId <= 0) {
        for (const gd of GLOVE_DEFS) {
          await p.query(
            `DELETE FROM wp_player_skins WHERE steamid = ? AND weapon_team = ? AND weapon_defindex = ?`,
            [steamid, team, gd]
          );
        }
        continue;
      }
      try {
        await p.query(
          `INSERT INTO wp_player_skins
            (steamid, weapon_team, weapon_defindex, weapon_paint_id, weapon_wear, weapon_seed, weapon_nametag, weapon_stattrak, weapon_stattrak_count)
           VALUES (?, ?, ?, ?, 0.01, 0, '', 0, 0)
           ON DUPLICATE KEY UPDATE weapon_paint_id = VALUES(weapon_paint_id), weapon_wear = VALUES(weapon_wear), weapon_seed = VALUES(weapon_seed)`,
          [steamid, team, defindex, paintId]
        );
      } catch {
        await p.query(
          `INSERT INTO wp_player_skins
            (steamid, weapon_team, weapon_defindex, weapon_paint_id, weapon_wear, weapon_seed)
           VALUES (?, ?, ?, ?, 0.01, 0)
           ON DUPLICATE KEY UPDATE weapon_paint_id = VALUES(weapon_paint_id), weapon_wear = VALUES(weapon_wear), weapon_seed = VALUES(weapon_seed)`,
          [steamid, team, defindex, paintId]
        );
      }
    }
    res.json({ ok: true, defindex, paint_id: paintId });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`weaponpaints-proxy listening on ${PORT}`);
});
