# 📸 Web Photobooth System

Production-ready photobooth system for weddings, events, exhibitions, and brand activations.

## Applications

| App | URL | Purpose |
|-----|-----|---------|
| **Photobooth Client** | `/` | Guest-facing touchscreen kiosk |
| **Print Station** | `/print` | Staff print queue dashboard |
| **Admin Panel** | `/admin` | Management & configuration |
| **Download Page** | `/download/:id` | Mobile photo download via QR |

---

## Quick Start

### Requirements
- Node.js 18+ 
- npm

### Install & Run

```bash
npm install
npm start
```

Server runs at: **http://localhost:3000**

Default admin login: `admin` / `admin123`

### Custom Port / URL

```bash
PORT=8080 BASE_URL=https://yourserver.com node index.js
```

---

## Project Structure

```
photobooth/
├── index.js                  # Main Express + Socket.io server
├── database/
│   └── db.js                 # SQLite (sql.js) database layer
├── server/
│   └── imageService.js       # Sharp image composition engine
├── public/
│   ├── client/index.html     # Photobooth client UI
│   ├── print/index.html      # Print station dashboard
│   ├── admin/index.html      # Admin panel SPA
│   └── download/index.html   # QR download page
├── uploads/                  # Generated final photos (auto-managed)
├── frames/                   # Frame overlay images
└── database/
    └── photobooth.db         # SQLite database file (auto-created)
```

---

## Features

### Photobooth Client
- ✅ Fullscreen touch-optimized UI
- ✅ Live camera preview with front/back switch
- ✅ Mirror mode toggle
- ✅ Countdown timer (3-2-1) with flash effect
- ✅ Frame selection (loaded dynamically from server)
- ✅ Layout selection (1, 2, 3, or 4-photo strips/grids)
- ✅ Filter styles: Natural, Noir, Sepia, Warm, Cool, Vivid, Fade, Dramatic
- ✅ Optional guest name input
- ✅ Photo review screen before finalizing
- ✅ QR code display for mobile download
- ✅ Real-time print status via Socket.io
- ✅ Auto-return to welcome screen

### Print Station
- ✅ Live queue with real-time Socket.io updates
- ✅ Thumbnail previews for each session
- ✅ Print / Reprint / Delete actions
- ✅ Print-ready modal with browser print dialog
- ✅ Status badges: Pending → Printing → Printed
- ✅ Session counters in header
- ✅ Toast notifications for new photos

### Admin Panel
- ✅ Secure login (bcrypt password hashing)
- ✅ Dashboard with stats: total, today, printed, frames
- ✅ **Frame Management**: Upload PNG/JPG overlays, enable/disable, delete
- ✅ **Layout Builder**: Visual canvas editor with drag-friendly slot positioning
- ✅ **Print Queue**: View all sessions, delete entries
- ✅ **Analytics**: Session totals, print rate, recent activity
- ✅ **Event Settings**: Name, logo, background, QR expiration, cleanup time

### Image Engine (Server-side)
- ✅ Sharp-based composition — no canvas, no Canva
- ✅ PNG transparent frame overlay
- ✅ Multi-photo strip layout rendering
- ✅ Guest name text overlay with gold typography
- ✅ Filter applied at capture time in browser
- ✅ Auto-thumbnail generation
- ✅ Print-quality PNG output

### Auto Cleanup
- ✅ Configurable cleanup delay (default: 10 min after print)
- ✅ Deletes image files + database records
- ✅ Expired QR links return 410 Gone
- ✅ Cleanup runs every minute, expiry check every 5 min

---

## Frame Design Guide

Frames work as **transparent PNG overlays** composited on top of photos.

**Best practices:**
- Export from Canva as **PNG with transparent background**
- Design at **1200×1800px** for portrait strips, **1200×1200px** for quad grids
- Leave the center open where photos will appear
- Decorative borders, corners, flowers, text — all work perfectly

**Upload via:** Admin Panel → Frames → Upload Frame

---

## Layout System

Layouts define photo slot positions on the canvas. Pre-built defaults:

| Name | Photos | Canvas |
|------|--------|--------|
| Single Classic | 1 | 1200×1800 |
| Duo Strip | 2 | 1200×1800 |
| Triple Strip | 3 | 1200×1800 |
| Quad Grid | 4 | 1200×1200 |

Custom layouts via: Admin → Layouts → New Layout (visual builder)

---

## Tablet Setup

For best experience on a dedicated tablet:

1. Open browser in **fullscreen / kiosk mode**
2. Disable screen timeout / auto-lock
3. Allow camera permissions when prompted
4. Point browser at `http://SERVER_IP:3000/`

For Android kiosk mode:
```
chrome --kiosk http://SERVER_IP:3000
```

For iPad: Use Guided Access (Settings → Accessibility → Guided Access)

---

## Network Setup (Multi-device)

Run the server on a laptop/NUC, connect all tablets to the same WiFi:

```bash
# Find your local IP
ifconfig | grep "inet 192"   # macOS/Linux
ipconfig                      # Windows

# Start server with your IP as BASE_URL
BASE_URL=http://192.168.1.100:3000 node index.js
```

- Photobooth tablets: `http://192.168.1.100:3000/`
- Print station: `http://192.168.1.100:3000/print`
- Admin: `http://192.168.1.100:3000/admin`

---

## API Reference

### Public Endpoints
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/event` | Get active event settings |
| GET | `/api/frames` | List active frames |
| GET | `/api/layouts` | List active layouts |
| POST | `/api/session/photo` | Upload a single captured photo |
| POST | `/api/session/finalize` | Compose final image |
| GET | `/api/session/:id` | Get session for download page |
| PATCH | `/api/print/:id/status` | Update print status |

### Admin Endpoints (require session auth)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/login` | Admin login |
| POST | `/api/auth/logout` | Admin logout |
| PUT | `/api/event/:id` | Update event settings |
| POST | `/api/event/logo` | Upload event logo |
| POST | `/api/event/background` | Upload welcome background |
| GET | `/api/frames/all` | List all frames (inc. inactive) |
| POST | `/api/frames` | Upload new frame |
| PATCH | `/api/frames/:id/toggle` | Enable/disable frame |
| DELETE | `/api/frames/:id` | Delete frame |
| POST | `/api/layouts` | Create layout |
| PUT | `/api/layouts/:id` | Update layout |
| DELETE | `/api/layouts/:id` | Delete layout |
| GET | `/api/print/queue` | Get full print queue |
| DELETE | `/api/print/:id` | Delete session |
| GET | `/api/analytics` | Get analytics data |

---

## Socket.io Events

| Event | Direction | Payload |
|-------|-----------|---------|
| `new_photo` | Server → Clients | `{ id, guest_name, thumbnail, created_at }` |
| `print_status_update` | Server → Clients | `{ id, status }` |
| `session_deleted` | Server → Clients | `{ id }` |
| `print_deleted` | Server → Clients | `{ id }` |

---

## Changing Admin Password

Connect to the running server and update via API, or directly:

```javascript
const bcrypt = require('bcryptjs');
const { run } = require('./database/db');
// Then in an async context after initDB():
run("UPDATE admins SET password = ? WHERE username = 'admin'",
    [bcrypt.hashSync('your_new_password', 10)]);
```

---

## Production Deployment

For production, consider using PM2:

```bash
npm install -g pm2
pm2 start index.js --name photobooth
pm2 save
pm2 startup
```

With nginx reverse proxy, point to `localhost:3000` and configure WebSocket upgrade headers.
