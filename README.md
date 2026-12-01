# WeaponPaints HTTPS Proxy (Railway)

Namecheap no puede hablar al MySQL de Railway por TCP.  
Este servicio vive **junto al MySQL en Railway** y expone HTTPS; la web de primesports.gg llama aquí.

## Deploy en Railway (mismo proyecto que MySQL)

1. En el proyecto donde ya está MySQL → **Create** → **Empty service** (o GitHub con esta carpeta).
2. Si es empty: Settings → **Root Directory** = `services/weaponpaints-proxy` (si el repo es todo prime-sports).  
   O subí solo esta carpeta como servicio Node.
3. **Variables** del servicio proxy:
   - `PROXY_SECRET` = una clave larga secreta (ej. generá 32 chars)
   - Conectar MySQL: en Variables → **Add variable reference** desde el servicio MySQL:
     - `MYSQLHOST` → `${{MySQL.MYSQLHOST}}` (interno está bien)
     - `MYSQLPORT` → `${{MySQL.MYSQLPORT}}`
     - `MYSQLUSER` → `${{MySQL.MYSQLUSER}}`
     - `MYSQLPASSWORD` → `${{MySQL.MYSQLPASSWORD}}`
     - `MYSQLDATABASE` → `${{MySQL.MYSQLDATABASE}}`
4. Settings → **Networking** → **Generate Domain** (HTTPS público).
5. Copiá la URL: `https://xxxx.up.railway.app`

## En primesports.gg (Admin → DM)

- `weaponpaints_proxy_url` = `https://xxxx.up.railway.app`
- `weaponpaints_proxy_secret` = el mismo `PROXY_SECRET`

**Probar conexión** debe decir OK vía proxy.

## Endpoints

- `GET /health` header `X-Prime-Proxy-Secret`
- `GET /loadout?steamid=`
- `POST /save_skin` JSON `{steamid, defindex, paint_id, wear?}`
- `POST /save_knife` JSON `{steamid, knife}`
- `POST /save_gloves` JSON `{steamid, defindex, paint_id}`
