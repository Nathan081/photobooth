const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const session = require('express-session');
const cors = require('cors');
const morgan = require('morgan');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const fse = require('fs-extra');

const { initDB, query, run, get } = require('./database/db');
const { compositePhotos, createThumbnail } = require('./server/imageService');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

// Ensure directories exist
['uploads', 'frames', 'public/assets'].forEach(dir => {
  fse.ensureDirSync(path.join(__dirname, dir));
});

// Multer setup
const photoStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, 'uploads')),
  filename: (req, file, cb) => cb(null, `${Date.now()}_${Math.random().toString(36).substr(2,8)}${path.extname(file.originalname)}`)
});

const frameStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, 'frames')),
  filename: (req, file, cb) => cb(null, `frame_${Date.now()}${path.extname(file.originalname)}`)
});

const assetStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, 'public/assets')),
  filename: (req, file, cb) => cb(null, `asset_${Date.now()}${path.extname(file.originalname)}`)
});

const uploadPhoto = multer({ storage: photoStorage, limits: { fileSize: 20 * 1024 * 1024 } });
const uploadFrame = multer({ storage: frameStorage, limits: { fileSize: 10 * 1024 * 1024 } });
const uploadAsset = multer({ storage: assetStorage, limits: { fileSize: 20 * 1024 * 1024 } });

// Middleware
app.use(cors());
app.use(morgan('dev'));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(session({
  secret: 'photobooth_secret_2024',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Static files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/frames', express.static(path.join(__dirname, 'frames')));
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'public')));

// ========== PHOTOBOOTH CLIENT ==========
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/client/index.html'));
});

// ========== PRINT STATION ==========
app.get('/print', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/print/index.html'));
});

// ========== ADMIN PANEL ==========
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/admin/index.html'));
});

app.get('/admin/*path', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/admin/index.html'));
});

// ========== DOWNLOAD PAGE ==========
app.get('/download/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/download/index.html'));
});

// ========== AUTH MIDDLEWARE ==========
function requireAdmin(req, res, next) {
  if (req.session && req.session.adminId) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

// ========== API: AUTH ==========
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const admin = get('SELECT * FROM admins WHERE username = ?', [username]);
  if (!admin) return res.status(401).json({ error: 'Invalid credentials' });

  const valid = bcrypt.compareSync(password, admin.password);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

  req.session.adminId = admin.id;
  req.session.adminName = admin.username;
  res.json({ success: true, username: admin.username });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/auth/check', (req, res) => {
  if (req.session && req.session.adminId) {
    res.json({ authenticated: true, username: req.session.adminName });
  } else {
    res.json({ authenticated: false });
  }
});

// ========== API: EVENT SETTINGS ==========
app.get('/api/event', (req, res) => {
  const event = get('SELECT * FROM events WHERE active = 1 ORDER BY id LIMIT 1');
  res.json(event || {});
});

app.put('/api/event/:id', requireAdmin, (req, res) => {
  const { name, welcome_text, qr_expiration, cleanup_time, default_layout, default_frame } = req.body;
  run(`UPDATE events SET name=?, welcome_text=?, qr_expiration=?, cleanup_time=?, default_layout=?, default_frame=? WHERE id=?`,
    [name, welcome_text, qr_expiration || 1440, cleanup_time || 10, default_layout, default_frame, req.params.id]);
  res.json({ success: true });
});

app.post('/api/event/logo', requireAdmin, uploadAsset.single('logo'), (req, res) => {
  const eventId = req.body.eventId || 1;
  run('UPDATE events SET logo = ? WHERE id = ?', [`/public/assets/${req.file.filename}`, eventId]);
  res.json({ url: `/public/assets/${req.file.filename}` });
});

app.post('/api/event/background', requireAdmin, uploadAsset.single('background'), (req, res) => {
  const eventId = req.body.eventId || 1;
  run('UPDATE events SET background = ? WHERE id = ?', [`/public/assets/${req.file.filename}`, eventId]);
  res.json({ url: `/public/assets/${req.file.filename}` });
});

// ========== API: FRAMES ==========
app.get('/api/frames', (req, res) => {
  const frames = query('SELECT * FROM frames WHERE active = 1 ORDER BY created_at DESC');
  res.json(frames);
});

app.get('/api/frames/all', requireAdmin, (req, res) => {
  const frames = query('SELECT * FROM frames ORDER BY created_at DESC');
  res.json(frames);
});

app.post('/api/frames', requireAdmin, uploadFrame.single('frame'), (req, res) => {
  const { name } = req.body;
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  run('INSERT INTO frames (name, filename) VALUES (?, ?)', [name || req.file.filename, req.file.filename]);
  res.json({ success: true, filename: req.file.filename });
});

app.patch('/api/frames/:id/toggle', requireAdmin, (req, res) => {
  const frame = get('SELECT * FROM frames WHERE id = ?', [req.params.id]);
  if (!frame) return res.status(404).json({ error: 'Not found' });
  run('UPDATE frames SET active = ? WHERE id = ?', [frame.active ? 0 : 1, req.params.id]);
  res.json({ success: true });
});

app.delete('/api/frames/:id', requireAdmin, (req, res) => {
  const frame = get('SELECT * FROM frames WHERE id = ?', [req.params.id]);
  if (!frame) return res.status(404).json({ error: 'Not found' });

  const framePath = path.join(__dirname, 'frames', frame.filename);
  if (fs.existsSync(framePath)) fs.unlinkSync(framePath);

  run('DELETE FROM frames WHERE id = ?', [req.params.id]);
  res.json({ success: true });
});

// ========== API: LAYOUTS ==========
app.get('/api/layouts', (req, res) => {
  const layouts = query('SELECT * FROM layouts WHERE active = 1 ORDER BY photo_count, id');
  res.json(layouts.map(l => ({ ...l, config: JSON.parse(l.config) })));
});

app.get('/api/layouts/all', requireAdmin, (req, res) => {
  const layouts = query('SELECT * FROM layouts ORDER BY id');
  res.json(layouts.map(l => ({ ...l, config: JSON.parse(l.config) })));
});

app.post('/api/layouts', requireAdmin, (req, res) => {
  const { name, photo_count, config } = req.body;
  run('INSERT INTO layouts (name, photo_count, config) VALUES (?, ?, ?)',
    [name, photo_count, JSON.stringify(config)]);
  res.json({ success: true });
});

app.put('/api/layouts/:id', requireAdmin, (req, res) => {
  const { name, photo_count, config, active } = req.body;
  run('UPDATE layouts SET name=?, photo_count=?, config=?, active=? WHERE id=?',
    [name, photo_count, JSON.stringify(config), active !== undefined ? active : 1, req.params.id]);
  res.json({ success: true });
});

app.delete('/api/layouts/:id', requireAdmin, (req, res) => {
  run('DELETE FROM layouts WHERE id = ?', [req.params.id]);
  res.json({ success: true });
});

// ========== API: SESSIONS ==========
// Upload individual photo during session
app.post('/api/session/photo', uploadPhoto.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No photo' });

  const photoUrl = `/uploads/${req.file.filename}`;
  res.json({ url: photoUrl, filename: req.file.filename, path: req.file.path });
});

// Generate final composite image
app.post('/api/session/finalize', async (req, res) => {
  const { photos, layoutId, frameId, guestName, filter } = req.body;

  try {
    const layout = get('SELECT * FROM layouts WHERE id = ?', [layoutId]);
    if (!layout) return res.status(400).json({ error: 'Layout not found' });

    const frame = frameId ? get('SELECT * FROM frames WHERE id = ?', [frameId]) : null;

    const photoPaths = photos.map(p => path.join(__dirname, p.replace('/uploads/', 'uploads/')));

    const finalPath = await compositePhotos(photoPaths, layout, frame, guestName);
    const finalFilename = path.basename(finalPath);
    const finalUrl = `/uploads/${finalFilename}`;

    // Create thumbnail
    try { await createThumbnail(finalPath, 400); } catch(e) {}

    // Generate session ID
    const sessionId = uuidv4();
    const event = get('SELECT * FROM events WHERE active = 1 LIMIT 1');
    const expiresAt = Math.floor(Date.now() / 1000) + ((event?.qr_expiration || 1440) * 60);

    run(`INSERT INTO sessions (id, guest_name, frame_id, layout_id, filter, final_image, print_status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [sessionId, guestName || null, frameId || null, layoutId, filter || 'none', finalFilename, expiresAt]);

    // Generate QR code
    const downloadUrl = `${BASE_URL}/download/${sessionId}`;
    const qrDataUrl = await QRCode.toDataURL(downloadUrl, {
      width: 300,
      margin: 2,
      color: { dark: '#1a1a1a', light: '#ffffff' }
    });

    // Log analytics
    run("INSERT INTO analytics (event_type, session_id) VALUES ('session_complete', ?)", [sessionId]);

    // Notify print station
    io.emit('new_photo', {
      id: sessionId,
      guest_name: guestName,
      thumbnail: `/uploads/${finalFilename.replace('.png', '_thumb.png')}`,
      final_image: finalUrl,
      created_at: Date.now()
    });

    res.json({ sessionId, finalUrl, qrDataUrl, downloadUrl });

  } catch (e) {
    console.error('Finalize error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/session/:id', (req, res) => {
  const session = get('SELECT * FROM sessions WHERE id = ?', [req.params.id]);
  if (!session) return res.status(404).json({ error: 'Not found' });

  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at && now > session.expires_at) {
    return res.status(410).json({ error: 'Expired' });
  }

  res.json({
    ...session,
    final_url: session.final_image ? `/uploads/${session.final_image}` : null
  });
});

// ========== API: PRINT QUEUE ==========
app.get('/api/print/queue', (req, res) => {
  const items = query(`
    SELECT s.*, 
      '/uploads/' || s.final_image as final_url,
      '/uploads/' || REPLACE(s.final_image, '.png', '_thumb.png') as thumbnail_url
    FROM sessions s
    WHERE s.final_image IS NOT NULL
    ORDER BY s.created_at DESC
    LIMIT 50
  `);
  res.json(items);
});

app.patch('/api/print/:id/status', (req, res) => {
  const { status } = req.body;
  const now = status === 'printed' ? Math.floor(Date.now() / 1000) : null;
  run('UPDATE sessions SET print_status = ?, printed_at = ? WHERE id = ?', [status, now, req.params.id]);

  io.emit('print_status_update', { id: req.params.id, status });
  res.json({ success: true });
});

app.delete('/api/print/:id', requireAdmin, (req, res) => {
  const s = get('SELECT * FROM sessions WHERE id = ?', [req.params.id]);
  if (s) {
    const imgPath = path.join(__dirname, 'uploads', s.final_image);
    const thumbPath = imgPath.replace('.png', '_thumb.png');
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
    if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    run('DELETE FROM sessions WHERE id = ?', [req.params.id]);
  }
  io.emit('print_deleted', { id: req.params.id });
  res.json({ success: true });
});

// ========== API: ANALYTICS ==========
app.get('/api/analytics', requireAdmin, (req, res) => {
  const totalSessions = get('SELECT COUNT(*) as count FROM sessions');
  const printedSessions = get("SELECT COUNT(*) as count FROM sessions WHERE print_status='printed'");
  const todaySessions = get(`SELECT COUNT(*) as count FROM sessions WHERE created_at >= strftime('%s', 'now', 'start of day')`);
  const recentSessions = query(`SELECT * FROM sessions ORDER BY created_at DESC LIMIT 10`);

  res.json({
    total: totalSessions?.count || 0,
    printed: printedSessions?.count || 0,
    today: todaySessions?.count || 0,
    recent: recentSessions
  });
});

// ========== AUTO CLEANUP ==========
async function runCleanup() {
  const event = get('SELECT * FROM events WHERE active = 1 LIMIT 1');
  const cleanupMins = event?.cleanup_time || 10;
  const cutoff = Math.floor(Date.now() / 1000) - (cleanupMins * 60);

  const toDelete = query(
    "SELECT * FROM sessions WHERE print_status='printed' AND printed_at IS NOT NULL AND printed_at < ?",
    [cutoff]
  );

  for (const s of toDelete) {
    try {
      const imgPath = path.join(__dirname, 'uploads', s.final_image);
      const thumbPath = imgPath.replace('.png', '_thumb.png');
      if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
      run('DELETE FROM sessions WHERE id = ?', [s.id]);
      io.emit('session_deleted', { id: s.id });
    } catch (e) {
      console.error('Cleanup error:', e.message);
    }
  }

  if (toDelete.length > 0) {
    console.log(`Cleanup: removed ${toDelete.length} sessions`);
  }
}

// Also clean up expired QR sessions
async function cleanupExpired() {
  const now = Math.floor(Date.now() / 1000);
  const expired = query(
    "SELECT * FROM sessions WHERE expires_at IS NOT NULL AND expires_at < ? AND print_status != 'printed'",
    [now]
  );

  for (const s of expired) {
    try {
      const imgPath = path.join(__dirname, 'uploads', s.final_image);
      const thumbPath = imgPath.replace('.png', '_thumb.png');
      if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
      run('DELETE FROM sessions WHERE id = ?', [s.id]);
    } catch (e) {}
  }
}

setInterval(runCleanup, 60 * 1000);
setInterval(cleanupExpired, 5 * 60 * 1000);

// ========== SOCKET.IO ==========
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
});

// ========== START ==========
initDB().then(() => {
  server.listen(PORT, () => {
    console.log(`\n🎉 Photobooth Server running at ${BASE_URL}`);
    console.log(`📸 Photobooth: ${BASE_URL}/`);
    console.log(`🖨️  Print Station: ${BASE_URL}/print`);
    console.log(`⚙️  Admin Panel: ${BASE_URL}/admin`);
    console.log(`\nDefault admin: admin / admin123`);
  });
});
