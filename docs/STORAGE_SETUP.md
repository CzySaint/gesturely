# Setting up contributions

`/contribute` lets volunteers record clips. `/review` lets a reviewer check them and export the approved ones for training. Video goes from the browser straight to a private Cloudflare R2 bucket, and records go to Neon Postgres. Both have free plans that are enough to start.

**The notice and this checklist were not written or checked by a lawyer.** Read [Before you open it to the public](#before-you-open-it-to-the-public) before you ask anyone outside the team to contribute.

## Try it without any account

```bash
npm run dev
```

With none of the keys below set, the portal uses a test copy: real Postgres inside the process and files in `.portal-local/`, which git ignores. Open `/contribute`, agree, record and send. Then open `/review` on the same computer, at `http://localhost`. The email is `reviewer@gesturely.test`, and a password is made up on the first start in `.portal-local/reviewer-password`.

- With `npm run start`, add `PORTAL_LOCAL=1` to `.env.local`.
- Only one server at a time can use the test copy.
- `/review` refuses requests through ngrok or the local network. `/contribute` works there, and then the clips land on your computer.
- To start again, stop the server and delete `.portal-local/`.

If some keys are set and others are not, the portal switches itself off instead of using the test copy.

## 1. Cloudflare R2

1. In the Cloudflare dashboard, open **R2 Object Storage** and turn it on. Cloudflare asks for a payment method even for the free plan.
2. Create a bucket, for example `gesturely-contributions`. Keep the storage class **Standard**: the free plan does not cover Infrequent Access.
3. In the bucket's settings, leave **Public access** off: no `r2.dev` address and no custom domain. Do not reuse the public bucket from `scripts/upload_assets_r2.md`.
4. In the bucket's settings, add this **CORS policy**. Put your own address in place of `https://YOUR-SITE.vercel.app`, without a slash at the end.

```json
[
  {
    "AllowedOrigins": ["https://YOUR-SITE.vercel.app", "http://localhost:3000"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["content-type", "if-none-match"],
    "MaxAgeSeconds": 3600
  }
]
```

5. Under **Manage API tokens**, create a token with **Object Read & Write**, limited to this one bucket. Copy the access key ID and the secret, which is shown once. The account ID is on the R2 overview page.

What keeps it private and free:

- Every upload address is signed for one file, one type and one exact size. It works for 15 minutes and cannot replace a file. Every view address works for five minutes.
- Clips are limited to 10 seconds and 15 MB, and the server checks what really arrived.
- The app adds up the size of all files. It warns at 7 GB and refuses new clips at 8.5 GB, below the 10 GB-month of the free plan. It cannot see files that something else puts in the bucket or in your account.

## 2. Neon Postgres

1. Create a project at neon.tech. Choose a region close to your Vercel functions. None of the regions is in Kenya.
2. Press **Connect**, turn **Connection pooling** on, and copy the address. It contains `-pooler` and a password. Put it in quotes in `.env.local`, because it holds `&` and `?`.

## 3. Reviewer sign-in

Sign-in uses the [Better Auth](https://better-auth.com) library with its tables in the same Neon database. Neon's own managed version needs Next.js 16, and this project is on 15. Sign-up is closed: accounts are made only by the script below, and an account also has to be listed in `REVIEWER_EMAILS`. To add a reviewer, add their email there and run the script again.

## 4. Keys

Put these in `.env.local`, and in Vercel under **Settings, Environment Variables**, for Production only. Never commit them.

| Name | Where it comes from |
| --- | --- |
| `DATABASE_URL` | Neon, pooled connection |
| `R2_ACCOUNT_ID` | Cloudflare, R2 overview |
| `R2_BUCKET` | The bucket's name |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | The API token |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
| `REVIEWER_EMAILS` | Your email. Separate several with commas |
| `NEXT_PUBLIC_CONTRIBUTE_ENTITY` | Who is responsible, as shown in the notice, such as `Gesturely Team (CMI Hackathon)` |
| `NEXT_PUBLIC_CONTRIBUTE_EMAIL` | Optional. Where contributors can write to. Default: `alexanderwilliam6970@gmail.com` |
| `BETTER_AUTH_URL` | The site's address. Needed unless it is the production address of Vercel |
| `CRON_SECRET` | `openssl rand -hex 24`. Vercel uses it for the daily clean-up in `vercel.json` |
| `CONTRIBUTE_INVITE_CODES` | Optional. Codes you hand out. Recommended for the first weeks |

The two `NEXT_PUBLIC_` values are read when the site is built, so deploy again after changing them.

## 5. Create the tables and your account

```bash
npm run portal:setup
```

It creates the tables, tests the bucket (including that nobody can read it without the key, and the CORS policy), and asks for your password without showing it. Run it again after an update that adds a file to `db/`, or to change a password, which also signs that reviewer out everywhere.

```bash
npm run portal:check
```

This repeats the tests and changes nothing in the database.

## Reviewing

`A` approves, `R` rejects, `E` corrects the sign, `F` marks fingerspelling, and the space bar replays.

- After any decision the video is deleted, unless the signer allowed keeping it. A rejected video is always deleted.
- **Export dataset** saves `approved_export.jsonl` and `approved_export.manifest.json`. They hold points, the label, the signing hand and a random `signer_hash`, and nothing else about the person. They are still personal data: keep them off shared drives and out of git.
- Exports leave out everyone who withdrew. If someone withdraws later, the export shows it, with a list of clips to remove from your copies.

To train with an export, follow [ml/kaggle/FINGERSPELLING_V2.md](../ml/kaggle/FINGERSPELLING_V2.md), or for words:

```bash
python3 ml/data_prep.py words --takes approved_export.jsonl
```

## What is stored about a contributor

A random number, the language, the signing hand, the optional region and signing level, an invite code if one is used, what they agreed to and when, and their clips. No name, email, phone or IP address. The withdrawal code and the browser session are stored only as hashes. Cloudflare, Neon and Vercel may keep IP addresses in their own logs.

Withdrawing deletes the files, erases the optional details, ends the session and leaves the record that consent was given and ended. If a file cannot be deleted at once, it stays marked and is tried again when `/review` is opened, when someone uploads, and once a day.

## Before you open it to the public

These points come from reading Kenya's [Data Protection Act, 2019](https://kenyalaw.org/akn/ke/act/2019/24). They are questions for a lawyer, not legal advice.

- [ ] **Lawyer review.** A lawyer who knows Kenyan data protection law has read `lib/contribute/terms.ts`, and the draft banner was changed only after that.
- [ ] **Responsible person.** `NEXT_PUBLIC_CONTRIBUTE_ENTITY` names a real person or registered organization. A team name alone may not be enough, so ask. Someone reads the enquiries mailbox (s. 29).
- [ ] **Registration.** Ask whether you must register with the Office of the Data Protection Commissioner (ODPC). Small organizations can be exempt, but not for every purpose.
- [ ] **Impact assessment.** Video and points of faces and hands may count as biometric, and so sensitive, personal data. Ask whether s. 31 requires a data protection impact assessment before you start, and whether the Commissioner must be consulted.
- [ ] **Data outside Kenya.** Sections 48 and 49 ask for more than consent: also proof of proper safeguards. Collect the data processing agreements of Cloudflare, Neon and Vercel, and ask what the Commissioner needs to see.
- [ ] **Children.** Under-18s are blocked by their own statement only. Section 33 requires a parent's or guardian's consent and a way to check age. Do not collect clips in schools with this page.
- [ ] **Consent that can be understood.** The notice is in written English. Deaf contributors should get it in KSL or ASL video too, and someone to ask.
- [ ] **Breach plan.** Know who tells the Commissioner within 72 hours, and how contributors are told when you hold no contact details (s. 43).
- [ ] **Retention.** Decide when points are deleted for good, and put the date in the notice.
- [ ] **Requests.** Decide how you answer someone who asks for their data or its deletion without their code (s. 26, s. 40).
- [ ] **Models.** Decide what happens to a trained model after a withdrawal. The notice says it cannot unlearn.
- [ ] **Test run.** Contribute, review, export and withdraw once on the real site, and check in the R2 dashboard that the files are gone.

If you change the notice, give `TERMS_VERSION` in `lib/contribute/terms.ts` a new value. Each consent stores the version and the SHA-256 of the exact text.
