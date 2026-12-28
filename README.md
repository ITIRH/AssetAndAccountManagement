# UNDP IRH IT Portal

Internal web app for UNDP Istanbul Regional Hub IT team: asset search, hardware reports, price/depreciation calculator, and APAMA mailbox tracking.

Login password: `ITTools`

## Tabs

- **Search & Home (`/`)**: Search by name, asset tag, or serial number. Press `Ctrl + K` anywhere to jump to search.
- **Assets & Reports (`/reports`)**: Laptop list, devices over 4 years old, IT Room 10.04 stock, multi-laptop users, and CSV export.
- **Price Calculator (`/calculator`)**: LPL/UPL cost calculator and single or batch (Excel/CSV) depreciation (NBV) calculator.
- **Mailboxes (`/mailboxes`)**: APAMA mailbox list (E5/E3/HR/Non-Payroll filters) and Cost Recovery & COA table builder.
- **Account History (`/account-history`)**: Tracks daily added, removed, and changed APAMA accounts plus saved daily reports.

## Run Locally (Windows)

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open `http://localhost:3001`.

If your backend API URL is different, create `.env.local` in the project root:

```env
BACKEND_API_URL=http://10.20.103.37:3000
NEXT_PUBLIC_BACKEND_API_URL=http://10.20.103.37:3000
```

## Run on a Server (Docker + noVNC)

In the project folder on the server:

```bash
docker compose up -d --build
```

- Portal URL for the team: `http://<SERVER_IP>:3001`
- Remote browser for APAMA login (noVNC): `http://<SERVER_IP>:6080` (default password: `ITTools` — override by setting `VNC_PASSWORD=...` in `.env`)

### How to refresh APAMA Microsoft login (when SSO expires)

1. Go to **Account History** and click **Sign In (noVNC)**.
2. Enter the VNC password in the noVNC tab that opens.
3. Sign in with your Microsoft account + MFA (`Stay signed in -> Yes`).
4. Once the APAMA page loads, it scrapes the data and closes the browser automatically. Daily 09:00 checks run headless in the background after that.

## Where Data Is Stored

- On Windows: `apama-*.json`, `apama-*.csv`, `apama-history-archive/`, and `.edge-profile/` in the project folder.
- On Docker: everything lives in `./docker-data/` so rebuilding the container does not wipe history or the login session.
- To copy existing reports into Docker, copy `apama-*.json`, `apama-*.csv`, and `apama-history-archive/` into `docker-data/`.

## Useful Commands

```bash
# View Docker logs
docker compose logs -f

# Rebuild and restart after code changes
docker compose up -d --build
```
