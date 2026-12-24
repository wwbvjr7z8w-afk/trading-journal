// API del Trading Journal: login e salvataggio dei dati separati per utente.
// Utenti:   variabile d'ambiente JOURNAL_USERS  = {"username":"pbkdf2$...", ...}  (generata da /crea-utente.html)
// Segreto:  variabile d'ambiente JOURNAL_SECRET = stringa casuale lunga (firma le sessioni)
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/*" };

const SESSION_DAYS = 30;
const MAX_FAILS = 8;
const LOCK_MINUTES = 15;
const KEY_RE = /^tj3-[A-Za-z0-9._-]{1,200}$/;
const IMG_RE = /^img-[A-Za-z0-9_-]{1,80}$/;
const USER_RE = /^[a-z0-9._-]{2,40}$/;
const MAX_VALUE = 5 * 1024 * 1024;

const store = () =>
  globalThis.__TJ_TEST_STORE__ || getStore({ name: "trading-journal", consistency: "strong" });

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function getUsers() {
  let raw = {};
  try { raw = JSON.parse(process.env.JOURNAL_USERS || "{}"); } catch { throw new Error("JOURNAL_USERS non è un JSON valido"); }
  const out = {};
  for (const [u, h] of Object.entries(raw)) out[String(u).trim().toLowerCase()] = String(h);
  return out;
}
function secret() {
  const s = process.env.JOURNAL_SECRET || "";
  if (s.length < 16) throw new Error("Configurazione incompleta: manca JOURNAL_SECRET su Netlify");
  return s;
}
const hmac = (data) => crypto.createHmac("sha256", secret()).update(data).digest("base64url");
const tag = (hash) => crypto.createHash("sha256").update(hash).digest("hex").slice(0, 12);
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function checkPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iter = parseInt(parts[1], 10);
  const salt = Buffer.from(parts[2], "base64");
  const expected = Buffer.from(parts[3], "base64");
  if (!iter || !salt.length || !expected.length) return false;
  const got = crypto.pbkdf2Sync(String(password), salt, iter, expected.length, "sha256");
  return crypto.timingSafeEqual(got, expected);
}

function signToken(user, hash) {
  const p = Buffer.from(JSON.stringify({ u: user, h: tag(hash), exp: Date.now() + SESSION_DAYS * 864e5 })).toString("base64url");
  return p + "." + hmac(p);
}
function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [p, sig] = token.split(".");
  if (!safeEq(sig, hmac(p))) return null;
  let o; try { o = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
  if (!o || !o.u || !o.exp || o.exp < Date.now()) return null;
  const hash = getUsers()[o.u];
  // utente rimosso o password cambiata => sessione non più valida
  if (!hash || o.h !== tag(hash)) return null;
  return o.u;
}

async function login(req) {
  let body; try { body = await req.json(); } catch { return json({ error: "Richiesta non valida" }, 400); }
  const user = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");
  const users = getUsers();
  if (!Object.keys(users).length) return json({ error: "Nessun utente configurato: imposta JOURNAL_USERS su Netlify" }, 500);
  secret();
  if (!USER_RE.test(user) || !password) return json({ error: "Username o password errati" }, 401);

  const st = store();
  const failKey = `auth/fail/${user}`;
  let fail = null;
  try { fail = await st.get(failKey, { type: "json" }); } catch {}
  if (fail && fail.until > Date.now()) {
    const min = Math.ceil((fail.until - Date.now()) / 60000);
    return json({ error: `Troppi tentativi errati. Riprova tra ${min} minut${min === 1 ? "o" : "i"}.` }, 429);
  }
  const ok = users[user]
    ? checkPassword(password, users[user])
    : (checkPassword(password, "pbkdf2$210000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="), false);
  if (!ok) {
    const prev = fail && !(fail.until && fail.until <= Date.now()) ? fail.count || 0 : 0;
    const count = prev + 1;
    await st.setJSON(failKey, { count, until: count >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0 });
    await new Promise((r) => setTimeout(r, 400));
    return json({ error: "Username o password errati" }, 401);
  }
  if (fail) await st.delete(failKey);
  return json({ token: signToken(user, users[user]), user });
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  try {
    if (path[0] === "login" && req.method === "POST") return await login(req);

    const auth = req.headers.get("authorization") || "";
    const user = verifyToken(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "Sessione non valida o scaduta" }, 401);
    const st = store();
    const kvPrefix = `u/${user}/kv/`;
    const imgPrefix = `u/${user}/img/`;

    if (path[0] === "me") return json({ user });

    // Tutti i dati dell'utente (conti, operazioni, payout…)
    if (path[0] === "state" && req.method === "GET") {
      const { blobs } = await st.list({ prefix: kvPrefix });
      const data = {};
      await Promise.all(blobs.map(async (b) => {
        const v = await st.get(b.key, { type: "text" });
        if (v != null) data[b.key.slice(kvPrefix.length)] = v;
      }));
      return json({ data });
    }

    // Salvataggio a blocchi: { set: {chiave: valore}, del: [chiavi] }
    if (path[0] === "kv" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Richiesta non valida" }, 400); }
      const set = body && typeof body.set === "object" && body.set ? body.set : {};
      const del = Array.isArray(body && body.del) ? body.del : [];
      for (const k of [...Object.keys(set), ...del]) if (!KEY_RE.test(k)) return json({ error: "Chiave non valida: " + k }, 400);
      for (const v of Object.values(set)) if (typeof v !== "string" || v.length > MAX_VALUE) return json({ error: "Valore non valido" }, 400);
      await Promise.all([
        ...Object.entries(set).map(([k, v]) => st.set(kvPrefix + k, v)),
        ...del.map((k) => st.delete(kvPrefix + k)),
      ]);
      return json({ ok: true });
    }

    // Screenshot dei trade
    if (path[0] === "img") {
      if (!path[1] && req.method === "GET") {
        const { blobs } = await st.list({ prefix: imgPrefix });
        return json({ ids: blobs.map((b) => b.key.slice(imgPrefix.length)) });
      }
      const id = decodeURIComponent(path[1] || "");
      if (!IMG_RE.test(id)) return json({ error: "Immagine non valida" }, 400);
      if (req.method === "GET") {
        const v = await st.get(imgPrefix + id, { type: "text" });
        if (v == null) return json({ error: "Immagine non trovata" }, 404);
        return new Response(v, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, max-age=86400" } });
      }
      if (req.method === "PUT") {
        const v = await req.text();
        if (!v.startsWith("data:image/") || v.length > 8 * 1024 * 1024) return json({ error: "Immagine non valida o troppo grande" }, 400);
        await st.set(imgPrefix + id, v);
        return json({ ok: true });
      }
      if (req.method === "DELETE") { await st.delete(imgPrefix + id); return json({ ok: true }); }
    }
    return json({ error: "Non trovato" }, 404);
  } catch (e) {
    return json({ error: e && e.message ? e.message : "Errore del server" }, 500);
  }
};
