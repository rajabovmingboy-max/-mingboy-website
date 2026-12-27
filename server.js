require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(__dirname, "public", "uploads");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.includes("CHANGE_THIS")) {
  console.error("Set a strong ADMIN_PASSWORD in .env before starting the site.");
  process.exit(1);
}
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 ||
    process.env.SESSION_SECRET.includes("CHANGE_THIS")) {
  console.error("Set a random SESSION_SECRET (32+ characters) in .env.");
  process.exit(1);
}

const db = new Database(path.join(DATA_DIR, "mingboy.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT DEFAULT '',
 price TEXT DEFAULT '', image TEXT DEFAULT '', link TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
 contact TEXT NOT NULL, subject TEXT DEFAULT '', body TEXT NOT NULL, attachment TEXT DEFAULT '',
 status TEXT DEFAULT 'new', reply TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 replied_at TEXT
);
`);
const adminCount = db.prepare("SELECT COUNT(*) n FROM admins").get().n;
if (!adminCount) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
  db.prepare("INSERT INTO admins(username,password_hash) VALUES(?,?)")
    .run(process.env.ADMIN_USERNAME || "mingboy", hash);
}
const defaults = {
  tagline: "Gaming • Media • Advertising • Products",
  about: "MINGBOY — gaming, media va hamkorlik uchun rasmiy sahifa.",
  telegram: "https://t.me/mingb0y",
  instagram: "", facebook: "", tiktok: "", youtube: "",
  youtube_video: ""
};
const insertSetting = db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)");
Object.entries(defaults).forEach(([k,v]) => insertSetting.run(k,v));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  name: "mingboy_admin",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 8*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, "public")));
const upload = multer({
  storage: multer.diskStorage({
    destination: (_,__,cb) => cb(null, UPLOAD_DIR),
    filename: (_,file,cb) => cb(null, crypto.randomBytes(12).toString("hex") + path.extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_,file,cb) => {
    const ok = /^(image\/(jpeg|png|webp|gif)|video\/mp4|application\/pdf)$/.test(file.mimetype);
    cb(ok ? null : new Error("Faqat JPG, PNG, WEBP, GIF, MP4 yoki PDF fayl."), ok);
  }
});
const contactLimiter = rateLimit({ windowMs: 15*60*1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15*60*1000, limit: 8, standardHeaders: true, legacyHeaders: false });

function adminOnly(req,res,next) {
  if (req.session && req.session.adminId) return next();
  return res.status(401).json({ error: "Admin tizimiga kiring." });
}
function getSettings() {
  return Object.fromEntries(db.prepare("SELECT key,value FROM settings").all().map(x => [x.key,x.value]));
}
function safeMessage(m) {
  return { id:m.id, token:m.token, name:m.name, contact:m.contact, subject:m.subject, body:m.body,
    attachment:m.attachment, status:m.status, reply:m.reply, created_at:m.created_at, replied_at:m.replied_at };
}
app.get("/api/public", (_,res) => {
  res.json({ settings:getSettings(), products:db.prepare("SELECT * FROM products ORDER BY id DESC").all() });
});
app.post("/api/contact", contactLimiter, upload.single("attachment"), (req,res) => {
  const { name, contact, subject="", body, website="" } = req.body;
  if (website) return res.status(400).json({error:"So‘rov qabul qilinmadi."}); // honeypot
  if (!name || !contact || !body || name.length>80 || contact.length>120 || body.length>3000)
    return res.status(400).json({error:"Ism, aloqa va xabarni to‘g‘ri to‘ldiring."});
  const token = crypto.randomBytes(24).toString("hex");
  const attachment = req.file ? "/uploads/" + req.file.filename : "";
  const result = db.prepare(`INSERT INTO messages(token,name,contact,subject,body,attachment)
    VALUES(?,?,?,?,?,?)`).run(token, name.trim(), contact.trim(), String(subject).slice(0,120), body.trim(), attachment);
  res.json({ ok:true, token, id:result.lastInsertRowid, responseDeadlineHours:1 });
});
app.get("/api/contact-status/:token", (req,res) => {
  const m = db.prepare("SELECT status,reply,replied_at,created_at FROM messages WHERE token=?").get(req.params.token);
  if (!m) return res.status(404).json({error:"Murojaat topilmadi."});
  const created = new Date(m.created_at.replace(" ","T") + "Z").getTime();
  const elapsed = Date.now() - created;
  res.json({ status:m.status, reply:m.reply, replied_at:m.replied_at,
    overdue: m.status !== "replied" && elapsed >= 60*60*1000,
    telegram:getSettings().telegram || "https://t.me/mingb0y" });
});
app.post("/api/admin/login", loginLimiter, (req,res) => {
  const {username,password} = req.body || {};
  const admin = db.prepare("SELECT * FROM admins WHERE username=?").get(username || "");
  if (!admin || !bcrypt.compareSync(password || "", admin.password_hash))
    return res.status(401).json({error:"Login yoki parol noto‘g‘ri."});
  req.session.adminId = admin.id;
  res.json({ok:true,username:admin.username});
});
app.post("/api/admin/logout", adminOnly, (req,res) => req.session.destroy(() => res.json({ok:true})));
app.get("/api/admin/me", (req,res) => res.json({loggedIn:!!(req.session && req.session.adminId)}));
app.get("/api/admin/messages", adminOnly, (req,res) =>
  res.json(db.prepare("SELECT * FROM messages ORDER BY id DESC").all().map(safeMessage)));
app.post("/api/admin/messages/:id/reply", adminOnly, (req,res) => {
  const reply = String((req.body || {}).reply || "").trim();
  if (!reply || reply.length > 3000) return res.status(400).json({error:"Javobni kiriting (3000 belgigacha)."});
  const result = db.prepare("UPDATE messages SET reply=?,status='replied',replied_at=CURRENT_TIMESTAMP WHERE id=?")
    .run(reply, req.params.id);
  if (!result.changes) return res.status(404).json({error:"Murojaat topilmadi."});
  res.json({ok:true});
});
app.delete("/api/admin/messages/:id", adminOnly, (req,res) => {
  db.prepare("DELETE FROM messages WHERE id=?").run(req.params.id); res.json({ok:true});
});
app.post("/api/admin/products", adminOnly, upload.single("image"), (req,res) => {
  const {title,description="",price="",link=""} = req.body;
  if (!title || title.length>120) return res.status(400).json({error:"Mahsulot nomini kiriting."});
  const image = req.file ? "/uploads/"+req.file.filename : "";
  db.prepare("INSERT INTO products(title,description,price,image,link) VALUES(?,?,?,?,?)")
    .run(title.trim(),String(description).slice(0,2000),String(price).slice(0,80),image,String(link).slice(0,500));
  res.json({ok:true});
});
app.delete("/api/admin/products/:id", adminOnly, (req,res) => {
  db.prepare("DELETE FROM products WHERE id=?").run(req.params.id); res.json({ok:true});
});
app.put("/api/admin/settings", adminOnly, (req,res) => {
  const allowed = new Set(Object.keys(defaults));
  const stmt = db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  for (const [k,v] of Object.entries(req.body || {})) if (allowed.has(k) && typeof v === "string") stmt.run(k,v.slice(0,2000));
  res.json({ok:true,settings:getSettings()});
});
app.use((err,req,res,next) => {
  console.error(err.message);
  res.status(400).json({error:err.message || "So‘rovda xatolik."});
});
app.listen(PORT, () => console.log(`MINGBOY site running at http://localhost:${PORT}`));
