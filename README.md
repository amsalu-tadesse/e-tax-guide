# Ethiopian Federal e-Tax Declaration Guide

A web guide for **federal taxpayers in Ethiopia** (companies, federal public enterprises, federal bodies, NGOs and international organizations registered with the Ministry of Revenues). It explains in plain language what a taxpayer must do, when, and what the law says, with references to the current proclamations and regulations.

## Main purpose

Ethiopian tax law is spread across many proclamations, regulations and amendments, and several were changed in 2024–2026. This platform puts that material into one practical, searchable guide so a taxpayer or accountant can:

- **Find out which taxes apply to them.** A declaration wizard asks for the business sector (ESIC classification) and a few questions. It then lists the taxes that apply, the tax period, how to calculate each one, when and where to pay, and the penalties for paying late.
- **Follow the 13 tax administration procedures** step by step:
  1. Taxpayer Registration and TIN
  2. Taxpayer Representation
  3. Tax Record-Keeping and Documentation
  4. Tax Declaration and Filing (the interactive wizard)
  5. Tax Assessment
  6. Tax Payment and Collection
  7. Tax Refunds
  8. Tax Audits and Examination
  9. Tax Objections and Dispute Resolution
  10. Tax Enforcement and Recovery
  11. Tax Rulings and Interpretations
  12. Tax Appeals and the Tax Appeal Commission
  13. Tax Compliance, Penalties and Offences
- **Look up rates and deadlines** for Business Income Tax, PAYE, withholding tax, VAT, import advance tax, excise, rental income, Schedule D income, digital services income and stamp duty, plus the tax calendar.
- **Check the source.** Each rule cites its article, and the original legal texts are included in `resources/`.

The content comes from the official *E-Tax Guide Content Final.pdf*, which is the source of truth for the guide.

There is also a **password-protected admin panel** (`/admin`). Content editors can use it to update rates, taxes, procedures, sector notes, the calendar and penalties without touching code. Every save is validated and keeps a backup of the previous version, and an earlier version can be restored from the admin.

## How it works

| Part | What it is |
|---|---|
| `index.html`, `assets/` | The public guide (single page, responsive) |
| `admin.html` | The content admin panel |
| `data/content.json` | **All guide content.** The site reads it, and the admin writes to it |
| `data/backups/` | Automatic backups made on every save (last 50 kept) |
| `data/auth.json` | Hashed admin password (scrypt). Not committed to git |
| `resources/` | Source laws (PDF + extracted text), ESIC classification, research notes |
| `server.js` | Small Node.js server: static files + JSON API. **No dependencies** |

## Run locally

Requirements: **Node.js 18.11 or newer**. There's nothing to install with `npm install`.

```bash
npm start          # or: node server.js
# Guide:  http://localhost:3000
# Admin:  http://localhost:3000/admin
```

On the first run the server prints a random admin password in the terminal. Sign in with it, then change it in **Admin → Settings**. For development, `npm run dev` restarts the server whenever `server.js` changes.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `ADMIN_PASSWORD` | – | If set, sets or overrides the admin password on every start |

## Deploy to production

Any server that can run Node 18+ will work: a VPS (Ubuntu or Debian), a cloud VM, or a container platform with a persistent disk. Below is the recommended setup: **Node + systemd + Nginx + HTTPS**.

> **Important:** the server saves edits to `data/content.json` and `data/backups/`. Deploy it where the `data/` folder is **writable and persistent**. On hosts with temporary filesystems (many serverless or free tiers), admin edits would be lost on restart. Run **one instance only**, because admin sessions are kept in memory.

### 1. Copy the code to the server

```bash
sudo apt update && sudo apt install -y nodejs nginx   # make sure node -v is 18.11 or newer
sudo mkdir -p /opt/etax && sudo chown $USER /opt/etax
git clone <your-repo-url> /opt/etax        # or upload the folder with scp/rsync
cd /opt/etax
node server.js                             # quick test, then stop with Ctrl+C
```

If the distribution's Node.js is older than 18.11, install a current version from [NodeSource](https://github.com/nodesource/distributions) or with `nvm`.

### 2. Run it as a service (systemd)

Create `/etc/systemd/system/etax.service`:

```ini
[Unit]
Description=Ethiopian e-Tax Guide
After=network.target

[Service]
WorkingDirectory=/opt/etax
ExecStart=/usr/bin/node server.js
Environment=PORT=3000
# Optional: set the admin password here (remove this line after the first start to keep the one changed in Settings)
# Environment=ADMIN_PASSWORD=change-me-strong-password
User=www-data
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo chown -R www-data:www-data /opt/etax/data     # the service must be able to write content and backups
sudo systemctl daemon-reload
sudo systemctl enable --now etax
sudo journalctl -u etax -n 20                      # shows the first-run admin password
```

### 3. Put Nginx in front and enable HTTPS

Create `/etc/nginx/sites-available/etax`:

```nginx
server {
    listen 80;
    server_name etax.example.com;

    client_max_body_size 6m;          # content saves can be up to 5 MB

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/etax /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d etax.example.com          # free HTTPS certificate
```

Always serve the site over **HTTPS**, because the admin password and session cookie travel over this connection. Keep port 3000 closed to the outside (for example `sudo ufw allow 'Nginx Full'` and nothing else). The app should only be reachable through Nginx.

### Alternative: Docker

There is no Dockerfile in the repo yet. This minimal one works:

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

```bash
docker build -t etax-guide .
docker run -d --name etax -p 3000:3000 \
  -v etax-data:/app/data \
  -e ADMIN_PASSWORD='change-me-strong-password' \
  --restart unless-stopped etax-guide
```

The volume mounted on `/app/data` keeps content and backups when the container is rebuilt. On the very first run, copy the repo's `data/content.json` into the volume (or bind-mount the `data/` folder instead) so the site has content to serve.

### Updating

```bash
cd /opt/etax
cp data/content.json ~/content-$(date +%F).json    # safety copy of live content
git pull
sudo systemctl restart etax
```

Admin edits on the live server change `data/content.json` there. Before pulling code changes that also touch `content.json`, decide which version to keep, so a `git pull` does not overwrite content that was edited live (or fail because of a conflict).

### Backups

Back up the whole `data/` folder regularly (for example with a daily cron job or your host's snapshots). The built-in backups in `data/backups/` protect against bad edits, but they won't help if the disk itself is lost.

## Disclaimer

This guide summarizes Ethiopian federal tax law for general information. It is not legal advice. Always check the official proclamations and the Ministry of Revenues for the current rules.
