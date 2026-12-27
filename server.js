require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const { createClient } = require('@supabase/supabase-js');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');

const required = ['ADMIN_PASSWORD','SESSION_SECRET','DATABASE_URL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'];
for (const key of required) {
  if (!process.env[key] || process.env[key].includes('PUT_') || process.env[key].includes('PASTE_')) {
    console.error(`Missing or placeholder environment variable: ${key}`); process.exit(1);
  }
}
if (process.env.SESSION_SECRET.length < 32 || process.env.ADMIN_PASSWORD.length < 12) {
  console.error('SESSION_SECRET must be 32+ characters and ADMIN_PASSWORD at least 12 characters.'); process.exit(1);
}
const app = express();
const PORT = Number(process.env.PORT || 3000);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5, idleTimeoutMillis: 30000 });
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const BUCKET = process.env.SUPABASE_BUCKET || 'mingboy-media';

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, description TEXT DEFAULT '', price TEXT DEFAULT '', image TEXT DEFAULT '', link TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS messages (id BIGSERIAL PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, contact TEXT NOT NULL, subject TEXT DEFAULT '', body TEXT NOT NULL, attachment TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'new', reply TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), replied_at TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS banners (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, image TEXT NOT NULL, link TEXT DEFAULT '', active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS videos (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, description TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  `);
  const count = await pool.query('SELECT COUNT(*)::int AS n FROM admins');
  if (!count.rows[0].n) {
    await pool.query('INSERT INTO admins(username,password_hash) VALUES($1,$2)', [process.env.ADMIN_USERNAME || 'mingboy', bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12)]);
  }
  const defaults = { tagline:'Gaming • Media • Advertising • Products', about:'MINGBOY — gaming, media va hamkorlik uchun rasmiy sahifa.', telegram:'https://t.me/mingb0y', instagram:'', facebook:'', tiktok:'', youtube:'', contact_email:'' };
  for (const [k,v] of Object.entries(defaults)) await pool.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[k,v]);
  const { data, error } = await supabase.storage.getBucket(BUCKET);
  if (error || !data) {
    const made = await supabase.storage.createBucket(BUCKET, { public: true, fileSizeLimit: 15728640, allowedMimeTypes: ['image/jpeg','image/png','image/webp','image/gif','application/pdf','video/mp4'] });
    if (made.error && !String(made.error.message).toLowerCase().includes('already')) throw made.error;
  }
}

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'mingboy_admin', secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15*1024*1024 }, fileFilter: (_req,file,cb) => {
  const ok = ['image/jpeg','image/png','image/webp','image/gif','application/pdf','video/mp4'].includes(file.mimetype);
  cb(ok ? null : new Error('Faqat JPG, PNG, WEBP, GIF, MP4 yoki PDF fayl.'), ok);
}});
const contactLimiter = rateLimit({ windowMs: 15*60*1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15*60*1000, limit: 8, standardHeaders: true, legacyHeaders: false });
function adminOnly(req,res,next) { if (req.session?.adminId) return next(); return res.status(401).json({error:'Admin tizimiga kiring.'}); }
async function settingsObject() { const r=await pool.query('SELECT key,value FROM settings'); return Object.fromEntries(r.rows.map(x=>[x.key,x.value])); }
function publicMessage(m) { return {id:m.id,name:m.name,contact:m.contact,subject:m.subject,body:m.body,attachment:m.attachment,status:m.status,reply:m.reply,created_at:m.created_at,replied_at:m.replied_at}; }
async function storeFile(file, folder) {
  if (!file) return '';
  const ext = (path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g,'') || '.bin');
  const key = `${folder}/${Date.now()}-${crypto.randomBytes(10).toString('hex')}${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(key, file.buffer, { contentType:file.mimetype, upsert:false });
  if (error) throw error;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(key);
  return data.publicUrl;
}
app.get('/api/health', async (_req,res) => { try { await pool.query('SELECT 1'); res.json({ok:true,storage:BUCKET}); } catch { res.status(503).json({ok:false}); } });
app.get('/api/public', async (_req,res,next) => { try {
  const [settings,products,banners,videos]=await Promise.all([settingsObject(),pool.query('SELECT * FROM products ORDER BY id DESC'),pool.query('SELECT * FROM banners WHERE active=TRUE ORDER BY id DESC'),pool.query('SELECT * FROM videos ORDER BY id DESC')]);
  res.json({settings,products:products.rows,banners:banners.rows,videos:videos.rows});
} catch(e){next(e);} });
app.post('/api/contact', contactLimiter, upload.single('attachment'), async (req,res,next) => { try {
  const {name,contact,subject='',body,website=''}=req.body;
  if (website) return res.status(400).json({error:'So‘rov qabul qilinmadi.'});
  if (!name?.trim() || !contact?.trim() || !body?.trim() || name.length>80 || contact.length>120 || body.length>3000) return res.status(400).json({error:'Ism, aloqa va xabarni to‘g‘ri to‘ldiring.'});
  const attachment=await storeFile(req.file,'messages'); const token=crypto.randomBytes(24).toString('hex');
  const r=await pool.query('INSERT INTO messages(token,name,contact,subject,body,attachment) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[token,name.trim(),contact.trim(),String(subject).slice(0,120),body.trim(),attachment]);
  res.json({ok:true,token,id:r.rows[0].id,responseDeadlineHours:1});
} catch(e){next(e);} });
app.get('/api/contact-status/:token', async (req,res,next)=>{try{
  const r=await pool.query('SELECT status,reply,replied_at,created_at FROM messages WHERE token=$1',[req.params.token]);
  if(!r.rowCount)return res.status(404).json({error:'Murojaat topilmadi.'}); const m=r.rows[0]; const overdue=m.status!=='replied' && Date.now()-new Date(m.created_at).getTime()>=3600000;
  const s=await settingsObject(); res.json({status:m.status,reply:m.reply,replied_at:m.replied_at,overdue,telegram:s.telegram||'https://t.me/mingb0y'});
}catch(e){next(e);}});
app.post('/api/admin/login',loginLimiter,async(req,res,next)=>{try{
  const {username,password}=req.body||{}; const r=await pool.query('SELECT * FROM admins WHERE username=$1',[username||'']);
  if(!r.rowCount||!bcrypt.compareSync(password||'',r.rows[0].password_hash))return res.status(401).json({error:'Login yoki parol noto‘g‘ri.'});
  req.session.regenerate(err=>{if(err)return next(err);req.session.adminId=r.rows[0].id;req.session.save(e=>e?next(e):res.json({ok:true,username:r.rows[0].username}));});
}catch(e){next(e);}});
app.post('/api/admin/logout',adminOnly,(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/admin/me',(req,res)=>res.json({loggedIn:!!req.session?.adminId}));
app.get('/api/admin/messages',adminOnly,async(_req,res,next)=>{try{const r=await pool.query('SELECT * FROM messages ORDER BY id DESC');res.json(r.rows.map(publicMessage));}catch(e){next(e);}});
app.post('/api/admin/messages/:id/reply',adminOnly,async(req,res,next)=>{try{const reply=String(req.body?.reply||'').trim();if(!reply||reply.length>3000)return res.status(400).json({error:'Javobni kiriting (3000 belgigacha).'});const r=await pool.query("UPDATE messages SET reply=$1,status='replied',replied_at=NOW() WHERE id=$2 RETURNING id",[reply,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Murojaat topilmadi.'});res.json({ok:true});}catch(e){next(e);}});
app.delete('/api/admin/messages/:id',adminOnly,async(req,res,next)=>{try{await pool.query('DELETE FROM messages WHERE id=$1',[req.params.id]);res.json({ok:true});}catch(e){next(e);}});
app.post('/api/admin/products',adminOnly,upload.single('image'),async(req,res,next)=>{try{const {title,description='',price='',link=''}=req.body;if(!title?.trim()||title.length>120)return res.status(400).json({error:'Mahsulot nomini kiriting.'});const image=await storeFile(req.file,'products');await pool.query('INSERT INTO products(title,description,price,image,link) VALUES($1,$2,$3,$4,$5)',[title.trim(),String(description).slice(0,2000),String(price).slice(0,80),image,String(link).slice(0,500)]);res.json({ok:true});}catch(e){next(e);}});
app.delete('/api/admin/products/:id',adminOnly,async(req,res,next)=>{try{await pool.query('DELETE FROM products WHERE id=$1',[req.params.id]);res.json({ok:true});}catch(e){next(e);}});
app.post('/api/admin/banners',adminOnly,upload.single('image'),async(req,res,next)=>{try{const title=String(req.body.title||'').trim();if(!title||!req.file)return res.status(400).json({error:'Banner nomi va rasmi kerak.'});const image=await storeFile(req.file,'banners');await pool.query('INSERT INTO banners(title,image,link) VALUES($1,$2,$3)',[title,image,String(req.body.link||'').slice(0,500)]);res.json({ok:true});}catch(e){next(e);}});
app.delete('/api/admin/banners/:id',adminOnly,async(req,res,next)=>{try{await pool.query('DELETE FROM banners WHERE id=$1',[req.params.id]);res.json({ok:true});}catch(e){next(e);}});
app.post('/api/admin/videos',adminOnly,async(req,res,next)=>{try{const title=String(req.body.title||'').trim(),url=String(req.body.url||'').trim();if(!title||!/^https:\/\//i.test(url))return res.status(400).json({error:'Video nomi va https havolasi kerak.'});await pool.query('INSERT INTO videos(title,url,description) VALUES($1,$2,$3)',[title,url,String(req.body.description||'').slice(0,1000)]);res.json({ok:true});}catch(e){next(e);}});
app.delete('/api/admin/videos/:id',adminOnly,async(req,res,next)=>{try{await pool.query('DELETE FROM videos WHERE id=$1',[req.params.id]);res.json({ok:true});}catch(e){next(e);}});
const allowedSettings=new Set(['tagline','about','telegram','instagram','facebook','tiktok','youtube','contact_email']);
app.put('/api/admin/settings',adminOnly,async(req,res,next)=>{try{for(const [k,v] of Object.entries(req.body||{}))if(allowedSettings.has(k)&&typeof v==='string')await pool.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,v.slice(0,2000)]);res.json({ok:true,settings:await settingsObject()});}catch(e){next(e);}});
app.post('/api/admin/password',adminOnly,async(req,res,next)=>{try{const {currentPassword,newPassword}=req.body||{};if(!newPassword||newPassword.length<12)return res.status(400).json({error:'Yangi parol kamida 12 belgidan iborat bo‘lsin.'});const r=await pool.query('SELECT password_hash FROM admins WHERE id=$1',[req.session.adminId]);if(!r.rowCount||!bcrypt.compareSync(currentPassword||'',r.rows[0].password_hash))return res.status(400).json({error:'Joriy parol noto‘g‘ri.'});await pool.query('UPDATE admins SET password_hash=$1 WHERE id=$2',[bcrypt.hashSync(newPassword,12),req.session.adminId]);res.json({ok:true});}catch(e){next(e);}});
app.use((err,_req,res,_next)=>{console.error(err);res.status(400).json({error:err.message||'So‘rovda xatolik.'});});
initDb().then(()=>app.listen(PORT,()=>console.log(`MINGBOY running on ${PORT}`))).catch(e=>{console.error('Startup failed:',e);process.exit(1);});
 
