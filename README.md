# English Immersion Attendance

Attendance register for the **Raise Them Foundation English Immersion Program at Mahama Camp**.

Facilitators sign in on their phones, take attendance each day, follow students who miss class and export reports to Excel. Records are saved **online with each class**, so nothing is lost when a phone changes or a facilitator leaves. The app uses the Raise Them Foundation logo and colours (navy `#1C3548`, gold `#B08D57`, font Source Sans 3).

## How it works

- **Accounts:** each person signs in with their **name and a 4-digit PIN**. No email is needed. The **first account created is the programme manager**.
- **Classes:** any facilitator can **create a class**. It is saved online straight away and gets a **class code** (for example `K7M Q2P`). Nobody needs to approve it.
- **Handover:** when a facilitator leaves, the manager removes them from the class and gives the class code to the new facilitator. The new facilitator creates an account, taps **Join a class**, types the code and sees **all students and every day's attendance**.
- **Forgot PIN:** the facilitator types their name and a class code they are in and chooses a new PIN, or the manager resets it. Records belong to the class, so they are never lost.
- **No internet:** marks are kept on the phone and go online automatically when the connection returns. A bar at the top always shows whether everything is saved online.

## Features

- **Attendance:** tap Present, Absent, Late or Excused, then **Save attendance**. The save message lists exactly what changed. **Cancel changes** undoes everything since the last save, and the app reminds you if you leave without saving.
- **Reasons:** add a short reason to an Absent or Excused mark (for example "sick").
- **No class today:** mark holidays so they do not count in anyone's attendance.
- **Follow-up alert:** students absent the last 3 class days in a row are listed at the top.
- **Who saved it:** each day shows who last saved it and when.
- **Students:** add one by one or paste a list, record **gender**, edit names, and mark students who **left the programme** (their history stays in reports).
- **Search:** find any student, even with small spelling mistakes, and see their attendance %, the **days they missed** with reasons, and every day's mark.
- **Reports:** totals per student and by gender for all time, this month, the last 7 days or chosen dates. Students below 75% are flagged.
- **Export to Excel:** choose **all days, one day, a date range or specific days**. The file has a Summary sheet (gender, totals, days missed with reasons) and a colour-coded Daily register.
- **Programme manager page:** every class with its code, facilitators, student numbers (female/male) and attendance; remove facilitators; reset PINs; make other managers; delete classes created by mistake.
- **How to use** guide built in, written for people who are new to apps.

## How marks count

| Mark | Counts as |
|---|---|
| Present | 100% |
| Late | 85% |
| Excused | 100% |
| Absent | 0% |

Days marked "No class" are not counted.

## Files

| File | What it is |
|---|---|
| `index.html` | The app: page, styles and script, with the logo built in. |
| `api/index.js` | The online part: accounts, classes and attendance, stored in Upstash Redis. Runs as a Vercel serverless function. |
| `assets/logo.webp` | The Raise Them Foundation logo. |

## Setting up on Vercel

1. Import this repository in Vercel (**Add New… → Project**), with **Framework Preset: Other**, and deploy.
2. Add the free database: in the project, open **Storage → Create Database → Upstash for Redis** (free plan), and **connect it to this project**. Vercel adds the connection settings automatically.
3. Redeploy (**Deployments → ⋯ → Redeploy**) so the app picks up the database.
4. Open the app and **create the first account**. It becomes the programme manager.
5. Optional: add the organisation's domain in **Settings → Domains**.

Every push to `main` updates the live app automatically.

A daily Vercel Cron visit (`vercel.json`) keeps the free Upstash database active during long holidays, because free databases are archived after 30 days without use.

PINs are stored only as secure hashes, sign-in is limited after repeated wrong PINs, and a facilitator can only open classes they belong to. The manager can see every class.
