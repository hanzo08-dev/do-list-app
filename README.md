# Do List — Full-Stack To-Do & Reminder App (PWA)

A clean, responsive, private full-stack task and reminder application built with **Node.js, Express, SQLite (`sql.js`), and Vanilla JS/CSS (PWA)**. Designed to work seamlessly on desktop and install directly onto your Android/iOS phone **without Android Studio**.

## Features
- **Private User Accounts**: Registration & login with salted `bcryptjs` password hashing and JWT authentication.
- **Full Task Management**: Create, edit, toggle complete, delete, search, filter by priority, and sort tasks.
- **Smart Views**: Today (with Overdue section), Next 7 Days (grouped day-by-day), Active, Overdue, Completed, and All Tasks.
- **Custom Lists / Categories**: Pre-seeded lists (Personal, Work, Study, Errands) plus custom color-coded lists.
- **Reminder Notifications**: Due dates, due times, and scheduled reminders with OS/browser notifications, gentle audio chime, and an interactive in-app alert banner (Complete, Snooze 15m, Snooze 1h, Dismiss).
- **Mobile-Ready PWA**: Responsive mobile bottom navigation, dark & light themes, offline app-shell caching, and installable app icon.

---

## Quick Local Setup

### Prerequisites
- **Node.js 18+** (Download from https://nodejs.org)

### 1. Install Dependencies
```bash
cd do-list-fullstack
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and set a strong `JWT_SECRET`:
```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

Edit `.env`:
```env
PORT=3000
HOST=0.0.0.0
NODE_ENV=development
JWT_SECRET=replace_with_a_long_random_secret_32_chars_or_more
JWT_EXPIRES_IN=7d
DB_PATH=./data/dolist.sqlite
CORS_ORIGIN=*
```

### 3. Run the App
```bash
npm start
# Or auto-restart during development:
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## How to Put "Do List" on Your Phone (NO Android Studio Required!)

Because Do List is built as a **Progressive Web App (PWA)**, you have 3 easy ways to use it on your phone without ever installing Android Studio:

### Method 1 (Recommended): Deploy Free with HTTPS & Install as an App
Installing a PWA with full native look & notifications requires HTTPS.
1. Upload this folder to a free GitHub repository.
2. Go to [Render.com](https://render.com) → **New +** → **Blueprint** (or **Web Service**) and connect your repository.
   - `render.yaml` is already included for automatic setup!
3. Once deployed, Render gives you a free HTTPS URL (e.g., `https://do-list-app.onrender.com`).
4. Open that link in **Chrome** (or Samsung Internet) on your phone.
5. Tap the browser menu (**⋮**) → **"Install app"** (or **"Add to Home screen"**), or tap the **"📲 Install on Phone / PC"** button inside the app sidebar!

### Method 2: Generate an Installable `.apk` File (Without Android Studio)
If you want an actual `.apk` file to install or share on Android:
1. First deploy your app to an HTTPS URL (Method 1 above).
2. Open [https://www.pwabuilder.com](https://www.pwabuilder.com) in your PC browser.
3. Paste your live HTTPS URL and click **Start**.
4. Click **Package for Stores** → **Android** → **Generate Package**.
5. Download the generated package containing your ready-to-install `.apk` file, transfer it to your phone (USB or WhatsApp/Telegram), and tap it to install!

### Method 3: Instant Local Wi-Fi Use (From Your PC)
1. Run `npm start` on your PC.
2. Look at the terminal output — it prints your **Phone Wi-Fi** URL (e.g., `http://192.168.1.15:3000`).
3. Make sure your phone and PC are on the same Wi-Fi, then open that URL in your phone's browser.
   *(Tip: If Windows Firewall prompts you, allow Node.js on Private Networks. To get instant HTTPS from your PC for notifications/PWA install, run `npx cloudflared tunnel --url http://localhost:3000`.)*

---

## API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/api/health` | No | Server health check |
| `POST` | `/api/auth/register` | No | Create account + default lists |
| `POST` | `/api/auth/login` | No | Sign in and receive JWT |
| `GET` | `/api/auth/me` | Bearer JWT | Get current user profile |
| `GET` | `/api/categories` | Bearer JWT | List user's custom lists with counts |
| `POST` | `/api/categories` | Bearer JWT | Create a new list |
| `DELETE` | `/api/categories/:id` | Bearer JWT | Delete a list |
| `GET` | `/api/tasks` | Bearer JWT | List tasks (`view`, `priority`, `category_id`, `search`, `sort`, `local_date`) |
| `GET` | `/api/tasks/reminders/due` | Bearer JWT | Poll due unsent reminders |
| `POST` | `/api/tasks` | Bearer JWT | Create a task |
| `PUT` | `/api/tasks/:id` | Bearer JWT | Update a task |
| `PATCH` | `/api/tasks/:id/toggle` | Bearer JWT | Toggle pending/completed |
| `PATCH` | `/api/tasks/:id/reminder-ack` | Bearer JWT | Dismiss or snooze reminder (`snooze_minutes`) |
| `DELETE` | `/api/tasks/:id` | Bearer JWT | Delete a task |
| `DELETE` | `/api/tasks/completed/clear` | Bearer JWT | Delete all completed tasks |
