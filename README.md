# English Immersion Attendance

Attendance register for the **Raise Them Foundation English Immersion Program at Mahama Camp**.

Facilitators use it on their phones to add their own students, take attendance each day, search for any student's attendance history and save reports as Excel files. It uses the Raise Them Foundation logo and colours (navy `#1C3548`, gold `#B08D57`, font Source Sans 3).

## Features

- **Cover page** with the foundation logo and a welcome message.
- **Attendance**: today is chosen automatically. Tap Present, Absent, Late or Excused for each student, then press **Save attendance**. The save message lists exactly what was added or changed. Changed your mind? **Cancel changes** puts the day back to how it was at the last save. Use the ‹ › arrows or the date box to mark or correct another day.
- **Search**: type any part of a student's name (spelling mistakes are tolerated) to open their page: attendance %, totals, a **Days missed** list and every day's mark.
- **Students**: add students one by one or paste a whole list, change names, remove students, and manage several classes.
- **Reports**: attendance per student for all time, this month, the last 7 days or chosen dates. Students below 75% are flagged.
- **Excel report** (needs internet): a *Summary* sheet and a colour-coded *Daily register* sheet.
- **Safety copy**: save and bring back all records, for example when moving to a new phone.
- **Start fresh**: delete everything on a phone so a new facilitator starts with an empty app.
- **How to use** guide built in, written for people who are new to apps.

## How marks count

| Mark | Counts as |
|---|---|
| Present | 100% |
| Late | 85% |
| Excused | 100% |
| Absent | 0% |

Attendance % = the average of a student's marks over the class days in the chosen period.

## Where records are kept

There is no server and no login. Each facilitator's records are saved only in the browser on their own phone (`localStorage`), so every new user starts with an empty app. Records are not shared between phones. Facilitators should save a **safety copy** every week.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app in one file: page, styles, script and the logo built in. Open it in any modern browser. |
| `assets/logo.webp` | The Raise Them Foundation logo, also kept as a separate image. |

## Deploying on Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. Click **Add New… → Project**, then **Import** `English-immersion-attendance`.
3. Set **Framework Preset** to **Other**. Leave the build and output settings empty. There is nothing to build.
4. Click **Deploy**. Vercel gives the app a `…vercel.app` address.
5. Later, add the organisation's domain in **Project → Settings → Domains** (for example `attendance.raisethemfoundation.org`) and add the DNS record Vercel shows you.

Every push to `main` updates the live app automatically.

> Choose the final address before facilitators start. Records are saved per web address, so moving from the `vercel.app` address to the organisation's domain later means each facilitator must save a safety copy and bring it back on the new address.

## Running it locally

Open `index.html` in a web browser. The page needs internet to load its font and to build the Excel report. Everything else runs in the browser.
