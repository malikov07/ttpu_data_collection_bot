# TTPU Student Data

Student data collection for **Turin Polytechnic University in Tashkent**:

- **Telegram bot:** students photograph their passport or ID card. The bot reads their data from it, then collects phone, group, a 3×4 photo, a CV and the other documents the university needs.
- **Staff website:** admins, tutors and group leaders sign in with a **login and password** to view, filter, edit and export students, and keep the **attendance journal**.
- **Staff in the bot:** the same staff can browse, search, edit and export students from Telegram after `/login`.

Everything runs as **one process** on one server with **PostgreSQL** (SQLite for local testing). The interface is in **Uzbek, Russian and English**.

| | Student | Group leader | Tutor | Admin |
|---|---|---|---|---|
| Fill in own data once (bot) | ✔ | ✔ (leaders are usually students too) | | |
| See students (website + bot) | | their group | their groups | all groups |
| Edit students, replace files, mark attendance | | their group | their groups | ✔ |
| Delete students | | | their groups | ✔ |
| Group leader accounts | | | of their groups | ✔ |
| Groups, tutors, admins, settings, activity log | | | | ✔ |

A tutor is given one or more groups (**Staff accounts → New account → Tutor**, then tick the groups; **Change groups** later). A tutor with **All groups** ticked sees every group. Tutors never see admins, other tutors, or leaders of other groups.

---

## How registration works

1. **Document.** The student sends a photo of the passport's main page, or of the **back** of the ID card. The bot reads the machine-readable zone (the lines with `<<<`): surname, name, date of birth, gender, document number, expiry date, PINFL and nationality. For an ID card, it then asks for the front side.
2. **Check.** The bot shows what it read and suggests the patronymic from the printed text (it isn't in the machine-readable lines), or asks for it. The student confirms.
3. **Phone** (share-contact button), **group**, **3×4 photo**, **CV** (PDF, Word, or photos of pages).
4. **Documents**, each as a PDF or photos of its pages:
   - **permanent address** certificate (doimiy yashash manzili, from my.gov.uz), required;
   - **temporary address** (vaqtinchalik propiska), optional: «Skip»;
   - **school leaving certificate** (shahodatnoma), required;
   - **medical form 086/u**, optional: «Skip».
5. **Certificates** (optional): IELTS, SAT, CEFR, olympiads… each as a PDF or photos, or «I have none». See below.
6. **Review card** with the 3×4 photo, then **Submit**. The group's leaders get a Telegram notification.

Before submitting, the student can fix any field separately: surname, name, patronymic and gender (in case glare garbled them), phone, group, photo, CV, each document (skipping an optional one again removes it), certificates, or a new document photo. Values protected by check digits (document number, expiry, PINFL, date of birth) can only change with a new photo. Anything the student typed instead of what was read is shown in the activity log.

**After submitting, the data is locked for the student.** Only staff can correct it (website or bot).

The bot asks for a new photo, with the reason, when:
- the photo is blurry, too small, or the bottom lines are cut off or unreadable;
- the document has expired, or the age is outside the allowed range;
- the document is already registered from another Telegram account;
- the "3×4 photo" isn't a vertical portrait with exactly one face.

Every value protected by the document's check digits must match, so misread data isn't accepted silently.

Small but sharp images, such as an e-ID downloaded from my.gov.uz, are enlarged before reading. **Foreign documents** work too: any ICAO passport or ID card (TD1/TD2/TD3). The PINFL is taken only from Uzbek documents, a student whose document has no patronymic can say so, and a photo of a visa instead of the passport page is refused with an explanation.

**Students who registered earlier** than a document was added to the form are reminded on /start; **👤 My profile** has a button for each document they are missing. Documents they already sent stay locked (staff can replace them on the website).

Each step replaces the previous screen, so the chat stays short. Error messages replace each other instead of piling up.

## Certificates and awards

Students add certificates in the registration form (step 11, after the documents), and later with **🏆 My certificates** in the bot: IELTS, TOEFL iBT, SAT, Duolingo, CEFR, the national certificate (Milliy sertifikat), olympiads and other awards.

1. The student chooses the type. No score is asked, to keep it quick: staff see it on the certificate itself. (Certificates sent before this change keep the score the student typed.)
2. They send the certificate as a PDF or photos of its pages.
3. It is saved when the form is submitted (or right away from «My certificates») and waits for review. The group's leaders get a Telegram message (if **Notify group leaders** is on).
4. Staff **accept** or **reject** it (optionally with a reason) on the website (**Certificates**, or the student's page) or in the bot (**🏆 Certificates**, `/certificates`, or the student card). The student gets a message with the decision.

Students can remove a certificate until it is accepted (up to 20 per student). Accepted certificates, and those under review, are listed in the Excel export.

## Privacy

- **Everything is processed on your server.** Text reading uses [RapidOCR](https://github.com/RapidAI/RapidOCR) (PaddleOCR models on ONNX Runtime) and face detection uses OpenCV's YuNet model. The models ship inside the installed packages and in `app/assets/`. There are **no network calls** in the image code, and no image or data is sent to any external or AI service.
- Students' files are sent through Telegram, since that's the channel they use. The bot reads them from Telegram when needed. Files that staff upload on the website are stored in `data/uploads`.
- Staff passwords are stored only as scrypt hashes. Sign-ins, edits (with before/after values), exports and every passport/CV view are recorded in the **activity log**.

---

## Quick start (local)

Requirements: Python 3.12+, Node.js 20+.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
(cd web && npm ci && npm run build)        # builds the website into web/dist
cp .env.example .env                       # set BOT_TOKEN and ADMIN_IDS
.venv/bin/python -m app.cli create-admin admin --name "Your Name"   # asks for a password
.venv/bin/python -m app                    # bot + website on http://localhost:8080
```

1. Create the bot with [@BotFather](https://t.me/BotFather) and put the token in `BOT_TOKEN`.
2. `ADMIN_IDS` (your Telegram ID, e.g. from [@userinfobot](https://t.me/userinfobot)) makes you an admin in the bot even before you have an account.
3. Sign in at `http://localhost:8080` with the admin login you created. In the bot, send `/login` to connect your Telegram to the same account.
4. **Groups → Import from EduPage** adds every group in the university's public timetable (https://ttpu.edupage.org). You can also type names in **Add groups**. Students can now register.
5. **Staff accounts → New account** for each tutor or group leader. You get a temporary password to hand over: the person must change it at the first sign-in, and sends `/login` to the bot to get the staff menus.

For frontend development with hot reload, run `npm run dev` in `web/` and open `http://localhost:5173`. It proxies `/api` to the Python app on :8080.

Forgot a password? Another admin can reset it on the website, or run `.venv/bin/python -m app.cli reset-password <login>`.

## Production (Docker, HTTPS)

You need a small server (2 vCPU / 2 GB RAM is enough; the OCR models use about 300 MB) and a domain pointing at it.

```bash
git clone https://github.com/malikov07/ttpu_data_collection_bot.git /opt/ttpu && cd /opt/ttpu
cp .env.example .env     # BOT_TOKEN, ADMIN_IDS, DOMAIN, POSTGRES_PASSWORD, BACKUP_PASSWORD
mkdir -p backups && chown 1000:1000 backups
docker compose up -d --build
docker compose exec bot python -m app.cli create-admin admin
docker compose exec bot python -m app.cli import-groups   # groups from EduPage
docker compose logs -f bot
```

Compose runs three services:
- **bot:** the Telegram bot and the website, in one container.
- **db:** PostgreSQL.
- **caddy:** gets an HTTPS certificate for `DOMAIN` automatically (once its DNS A record points at the server).

Database migrations run automatically on start. Run only **one** instance per bot token: stop the bot on your laptop before starting it on the server.

**Updating:** `cd /opt/ttpu && git pull && docker compose up -d --build`.

## Backups

Every day at `BACKUP_TIME` (03:00 Tashkent time by default) the bot:

1. puts everything into one zip, **encrypted with `BACKUP_PASSWORD`** (AES-256):
   - `database.sql` — the whole database;
   - `students.xlsx` — the students table;
   - `files/<group>/<student> [id]/` — each student's passport, photo, CV, other documents and certificates (whether sent through the bot or uploaded on the website);
   - `uploads/` — website uploads as stored, for restoring;
   - `missing-files.txt` — only if some files could not be downloaded from Telegram;
2. saves it on the server in `/opt/ttpu/backups/` and deletes backups older than `BACKUP_KEEP_DAYS` (30);
3. sends it to every admin in Telegram (`ADMIN_IDS` and admin accounts connected with `/login`). Telegram takes files up to 50 MB, so a bigger backup is sent in parts (`….zip.001`, `….zip.002`, …): save them in one folder and open the `.001` file.

Admins can make one at any time with **/backup** in the bot. If a backup fails, admins get a message.

Open a backup with **7-Zip** (Windows), **Keka** (macOS) or `7z x file.zip` (Linux) and the backup password. Windows' built-in zip can't open AES-encrypted archives.

Files students send through the bot are stored by Telegram. For backups the bot downloads each one once and keeps a copy on the server (the `telegram_files` Docker volume), so later backups only download new files. Each backup holds every file, so check the disk space: about `BACKUP_KEEP_DAYS` × the backup size.

**Restore** (replaces the current database):

```bash
cd /opt/ttpu
7z x backups/ttpu-backup-2026-01-31_0300.zip -o/tmp/restore     # asks for the backup password
docker compose stop bot
docker compose exec -T db psql -U bot -d ttpu_bot < /tmp/restore/database.sql
docker compose cp /tmp/restore/uploads/. bot:/app/data/uploads/   # if the archive has uploads
docker compose start bot
rm -rf /tmp/restore
```

## Bot profile

The bot's name, "About" text and description are in the translation files (`bot.name`, `bot.short_description`, `bot.description`) and are set in all three languages when the bot starts; only changed values are sent to Telegram.

The profile picture is `branding/avatar.svg` (rendered as `branding/avatar.png`). To upload it (or another image):

```bash
.venv/bin/python -m app.cli set-profile-photo              # branding/avatar.png
.venv/bin/python -m app.cli set-profile-photo other.jpg
```

## Configuration

Server settings live in `.env` (see [.env.example](.env.example)). Admins can change these on the website (**Settings**) or in the bot (`/admin` → Settings) without a restart:

| Setting | Meaning |
|---|---|
| Accept registrations | Off: students can't submit data |
| Notify group leaders | Telegram message to leaders about new students |
| Minimum / maximum age | Checked against the date of birth in the document |
| Max CV pages as photos | 1–10 |
| Attendance limits | Warning **above** N missed pairs, expulsion **at** M (default 25 / 37). Only unexcused absences (A) count |
| Semester start / end | Pairs are only created inside these dates (no start = from the current week) |
| Holidays | Days without pairs |

## Attendance

- Pairs come from the public **EduPage** timetable: every hour (`ATTENDANCE_SYNC=true`), or **Settings → Sync timetable**. Each published timetable covers its Monday–Sunday, cut short where the next one starts. Blocks longer than 3 periods (events) are skipped.
- **Attendance** shows each group's totals and the students close to or over the limits; open a group for the weekly journal. Click a cell: empty → **A** (absent) → **E** (excused) → empty. Empty = present.
- A sync never changes or removes a pair that has marks, and past days are final. Future unmarked pairs follow the timetable; unmarked pairs on holidays or outside the semester are removed.
- Only registered students appear. Every change is in the activity log.

## Staff features

| | Website | Bot |
|---|---|---|
| Browse by group, search (name, phone, document no., PINFL, @username) | ✔ | ✔ `/students`, `/find` |
| Student card with photo, passport, CV | ✔ (in-page viewer) | ✔ |
| Edit name, patronymic, birth date, gender, phone, group | ✔ | ✔ |
| Edit document number / expiry / PINFL, replace files | ✔ | |
| Review certificates (accept / reject with a reason) | ✔ | ✔ `/certificates` |
| Excel export (in the user's language) | ✔ | ✔ `/export` |
| Attendance journal, totals, students at risk | ✔ | |
| Delete students (admins, tutors of the group) | ✔ | ✔ |
| Groups (incl. import from EduPage), staff accounts, settings (admins) | ✔ | ✔ `/admin` |
| Activity log (admins) | ✔ | |

## Security

- **Sign-in:** login and password (scrypt hashes). The same error is returned for an unknown login and a wrong password. Attempts are rate-limited per login and per IP. Temporary passwords must be changed at the first sign-in.
- **Sessions:** a random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS). Only its hash is stored. Changing or resetting a password, or disabling an account, signs it out everywhere.
- **Requests:** CSRF is blocked by a required header with CORS disabled. A strict Content-Security-Policy, HSTS over HTTPS, and `nosniff` are set.
- **Permissions:** enforced server-side on every request. A leader asking for another group's student gets "not found".
- **Bot:** the `/login` password message is deleted immediately, and failed attempts lock out for 15 minutes.
- **Uploads:** file types are checked by content (magic bytes), not by name. Maximum 20 MB (the Telegram bot limit).

## Project layout

```
app/
  __main__.py          entry point: bot + website + background jobs
  cli.py               create-admin, reset-password
  config.py            settings from .env
  db/                  models, queries, migrations (Alembic), FSM storage
  handlers/            bot: common (/start, /login…), registration, staff, admin, ui (screens)
  web/                 website API (FastAPI): auth, students, groups, accounts, admin
  services/            mrz (parsing), vision (OCR + faces), export, passwords, validators, prefs
  assets/              YuNet face detection model
  i18n/                bot texts: uz, ru, en
web/                   website (React + TypeScript + Tailwind), texts in web/src/i18n
tests/                 MRZ parser, real OCR/face models, bot flows, website API, migrations
```

After changing `app/db/models.py`, create a migration with `.venv/bin/alembic revision --autogenerate -m "what changed"`.

## Tests

```bash
.venv/bin/python -m pytest          # 126 tests, including the real OCR/face models on synthetic images
(cd web && npm run typecheck)       # frontend types and translation completeness
```

## Notes

- Tested on synthetic passport and ID card images. Real photos vary (glare, angles, laminate), so try a few real documents before launch; blurry or glare-covered photos are rejected with a request to retake.
- The consent text refers to the Law of the Republic of Uzbekistan "On Personal Data". Have the university's legal/IT office review the wording and where the server is hosted.
