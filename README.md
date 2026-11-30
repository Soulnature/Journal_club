# Imaging Genetics Journal Club

**Live site: https://soulnature.github.io/Journal_club/**

We meet **every Monday, 13:00–14:00 (New York time)**, and take turns presenting one paper. This site lists who presents each week, which paper they picked, the PDF, and a weekly feed of new imaging-genetics papers you can choose from.

Anyone can view the site. To edit it (add your paper, upload a PDF, swap dates and so on) you need to join the GitHub repository once, as described below.

---

## Joining (one-time setup, about 5 minutes)

### 1. Get a GitHub account
If you don't have one, sign up at https://github.com/signup (it's free).

### 2. Ask to be added as a collaborator
Send your GitHub username to the organiser. They add you under *Settings → Collaborators*.
GitHub then emails you an invitation. **Accept it.** You can't edit until you do.
You can also accept it at https://github.com/Soulnature/Journal_club/invitations.

### 3. Create a personal access token
The site uses this token to save your edits to the repository.

1. Open the site and click **Sign in to edit** (top right), then **Create token on GitHub**.
   Or go straight to: https://github.com/settings/tokens/new?scopes=public_repo&description=Journal%20Club%20site
2. Leave **`public_repo`** ticked (it is pre-selected). Set *Expiration* to however long you like (for example 1 year).
3. Scroll down, click **Generate token**, and copy the string that starts with `ghp_…`.
4. Paste it into the site's sign-in box and click **Sign in**.

The token stays only in your browser. You won't need to enter it again on that device. On a new computer or browser, paste it again or make a new one.

> Treat the token like a password. If it leaks, delete it at https://github.com/settings/tokens and make a new one.

---

## Everyday use

### Fill in your paper
Find your week and click **Fill in my paper**. Enter the title, authors, journal, year and a DOI/URL, and optionally an abstract or notes. Then **Upload PDF** (max 25 MB) and click **Save**.

Your change shows up for you straight away. Everyone else sees it after about 1 minute, once GitHub Pages rebuilds.

### Pick a paper from the Paper Radar
The **Paper Radar** section lists about 80 recent papers on brain imaging × genetics. They come from PubMed, bioRxiv, medRxiv and Research Square (via Europe PMC), and the list **refreshes automatically every Monday**.
- Filter by **★ High-impact**, **Peer-reviewed** or **Preprints**, or type keywords such as `white matter` or `UK Biobank`.
- **Present this**: puts the paper on a session (by default the next one that has no paper yet). Afterwards, use **Edit** on that session to add the PDF.
- **♥ Recommend**: adds the paper to **Recommended by members**, with your name and an optional note, so others can see it.

### Cancel a week, swap dates, change the order

| I want to… | How |
|---|---|
| Skip a week (holiday, conference) and keep the turn order | Click **⋯** on that session → **Cancel & shift everyone later**. That presenter and everyone after them move back one week, and a new session is added at the end so nobody loses a turn. |
| Skip a week without shifting anyone | **⋯** → **Cancel this week**. The scheduled presenter misses that turn. |
| Undo a cancellation | **⋯** → **Restore this week** |
| Swap with someone / reorder | Click **⇅ Reorder** next to *Upcoming*. Drag the rows (or use the ↑ ↓ arrows), then click **Save order**. Each person's paper and PDF move with them, and the dates stay the same. |
| Change only the presenter of one week | **Edit** on that session → pick the presenter → **Save** |

### Manage (bottom of the page, signed-in users)
- **Presenters**: the list of people, one per line, in rotation order. Add new members here as well as on GitHub.
- **Generate schedule**: adds the next N weeks and continues the rotation from the last presenter. You can list dates to skip.
- **Add a single session**: adds one extra date.
- **Settings**: club name, location / Zoom link, weekday, time and time zone.

### Add the schedule to your calendar
Click **Subscribe calendar** and copy the link into Google Calendar (*Other calendars → From URL*) or Outlook (*Add calendar → Subscribe from web*). Changes then appear in your calendar automatically. Google can take a few hours to refresh.

---

## FAQ

**I signed in but get "no write access".** You haven't been added as a collaborator yet, or you haven't accepted the email invitation (step 2).

**"Token invalid or expired".** Make a new token (step 3) and sign in again.

**Someone else saved at the same moment.** The site retries automatically, so neither edit is lost. If you still see an error, reload and try again.

**I made a mistake.** Every save is a commit. The organiser can see and revert any change at https://github.com/Soulnature/Journal_club/commits/main.

**Are PDFs public?** Yes. The repository is public, so anyone with the link can download uploaded PDFs. If copyright is a concern, just give the DOI link.

---

## For the organiser

### Inviting a new member
1. *Settings → Collaborators → Add people* and enter their GitHub username.
2. On the site: *Manage → Presenters*, add their name, then **Save**.
3. Optionally, *Generate schedule* to add weeks for them.

### Paper Radar settings
- Runs every Monday at 10:00 UTC via [`.github/workflows/radar.yml`](.github/workflows/radar.yml).
  To refresh by hand: *Actions → Update Paper Radar → Run workflow*.
- To change the topic, edit the `IMAGING_TERMS` / `GENETICS_TERMS` lists in [`scripts/fetch_radar.py`](scripts/fetch_radar.py). A paper is included if its **title** contains an imaging term **and** its title or abstract contains a genetics term. `HIGH_IMPACT` controls which journals get the ★ badge.

### Where the data lives
Everything is plain files in this repository. The site is a static page that reads and writes them through the GitHub API.

| File | Contents |
|---|---|
| `data/schedule.json` | settings, presenters, sessions, member recommendations |
| `data/radar.json` | auto-fetched paper list (overwritten weekly) |
| `papers/*.pdf` | uploaded PDFs |
| `calendar.ics` | calendar feed, regenerated on every save |

You can also edit `data/schedule.json` directly on GitHub. After a manual edit, run `node scripts/build-data.mjs` to regenerate `calendar.ics`.

### Development
```bash
python3 -m http.server 8000            # preview at http://localhost:8000 (read-only locally)
node --test tests/*.test.mjs           # JS unit tests
python3 -m pytest tests/               # radar fetcher tests
python3 scripts/fetch_radar.py         # refresh data/radar.json by hand
```
