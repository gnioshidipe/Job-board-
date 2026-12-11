# Job Board

A simple job board. You paste a job link (with your referral code) into the admin page.
The app reads the job page, pulls out the title, a short description and a preview picture,
and puts the job at the **top** of the public home page. When a visitor clicks a job, they go
straight to the original site **using your referral link**.

- **Public site:** `/`. Lists all jobs, newest first, with search and company filters.
- **Admin page:** `/admin`. Password-protected. Post, edit, move to top and delete jobs, and see clicks per job.

## Posting a job
1. Go to `/admin` and log in.
2. Paste the job link, including your referral code, then click **Fetch details**.
3. The app fills in the title, company, description and picture. If the site has no preview
   picture, it takes a screenshot of the job page instead.
4. Edit anything you want (for example, write your own short description) and click **Publish job**.

Some sites (for example ones that load everything with JavaScript, or that block robots) give
little or no information. Then you just type the title and description yourself.

## Run it on your computer
Requires Node.js 18 or newer.

```bash
npm install
ADMIN_PASSWORD=your-secret-password npm start
```
Open http://localhost:3000. Admin page: http://localhost:3000/admin

To enable page screenshots locally, also run `npm install playwright && npx playwright install chromium`.

## Settings (environment variables)
| Name | What it does | Default |
|---|---|---|
| `ADMIN_PASSWORD` | Password for `/admin`. **Set this!** | `changeme` |
| `SITE_NAME` | Name shown at the top of the site | `Remote Job Board` |
| `SITE_TAGLINE` | Line under the name | Hand-picked remote and AI-training jobs… |
| `SESSION_SECRET` | Optional, secret used to sign the login cookie | derived from the password |
| `DATA_DIR` | Folder where jobs and screenshots are saved | `./data` |
| `PORT` | Web port | `3000` |

## Putting it online
Any host that runs Node.js or Docker works, for example Render, Railway, Fly.io or a VPS.
Jobs are saved to a file in `DATA_DIR`, so give the app a **persistent disk/volume** mounted
at that folder. Otherwise jobs disappear when the host restarts the app.

The included `Dockerfile` contains Chromium, so screenshots work out of the box:
```bash
docker build -t job-board .
docker run -p 3000:3000 -e ADMIN_PASSWORD=your-secret-password -v jobdata:/data job-board
```
