# RepVault

**Tagline:** Scan in, show up, renew on time. The QR-first member engine for Indian gyms and studios.

RepVault is vertical SaaS for independent gyms, yoga studios, CrossFit/functional boxes, and dance and martial-arts studios in India. A QR code at the entrance handles member check-in and walk-in trial sign-ups. Attendance data then drives the money features: WhatsApp renewal reminders with UPI links, churn alerts when a member stops showing up, PT session booking with trainer commissions, and gamified challenges that keep members coming back.

**Status:** MVP, demo data, simulated messaging and payments. Live site (planned): [repvault.craftlayer.store](https://repvault.craftlayer.store).

## How to run

Requirements: Node 20.9+ and pnpm 11.

```bash
pnpm install
cp .env.example .env      # optional; defaults work for local dev
pnpm dev                  # http://localhost:3142
```

The first request creates a local Postgres (PGlite) database in `./.data/pglite`, runs the migrations in `drizzle/` and seeds a fictional demo gym. Set `DATABASE_URL` to use a real Postgres instead.

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server on port 3142 (webpack) |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Quality gates (CI runs all of them plus the build) |
| `pnpm db:migrate` | Apply the committed migrations in `drizzle/` to `DATABASE_URL` |
| `pnpm db:seed` | Seed an empty database (safe to run twice); `pnpm db:seed --reset` wipes and reseeds the demo gym only; other gyms in the database stay as they are |
| `pnpm db:generate` | Generate a SQL migration after changing `src/server/db/schema.ts` |
| `pnpm exec astryx doctor --built .` | Check Astryx design-system usage |

## Deploy (Cloudflare Workers)

The app runs on Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare) at `https://repvault.craftlayer.store`. Config lives in `wrangler.jsonc` and `open-next.config.ts` (no caches: every page is dynamic).

| Command | What it does |
|---|---|
| `pnpm cf:build` | Build the Worker into `.open-next/` |
| `pnpm cf:preview` | Build and run it locally in workerd |
| `pnpm cf:deploy` | Build and deploy |
| `pnpm cf-typegen` | Regenerate `cloudflare-env.d.ts` after changing `wrangler.jsonc` |

**Bindings**

| Binding | Type | Notes |
|---|---|---|
| `ASSETS` | Static assets | `.open-next/assets` |
| `WORKER_SELF_REFERENCE` | Service | Points at the `repvault` Worker itself (OpenNext) |
| `HYPERDRIVE` | Hyperdrive | Postgres (Neon). Replace `REPLACE_WITH_HYPERDRIVE_ID` in `wrangler.jsonc` with the real config ID |

RepVault stores no uploads, so there is no R2 binding.

**Vars:** `APP_URL=https://repvault.craftlayer.store`. Optional: `DEMO_MODE` (default `on`, which shows the demo gym's staff OTPs on screen, never another gym's; `off` also makes a missing `SESSION_SECRET` a hard error).

**Secrets** (`wrangler secret put <NAME>`): `SESSION_SECRET` (32+ random characters, signs the staff session cookie; without it the app falls back to an insecure dev secret).

**Database:** on Workers each request opens its own `pg` pool over `HYPERDRIVE.connectionString`; PGlite is replaced by a stub in the Worker build and is not bundled. Migrations and seeding do not run on Workers. Before the first deploy run, against the Neon database:

```bash
DATABASE_URL=postgres://... pnpm db:migrate
DATABASE_URL=postgres://... pnpm db:seed
```

## Demo walkthrough

The demo gym is **Kesari Forge Fitness (Demo)**, a fictional gym in Indore with about 45 members, 5 walk-in leads, 2 trainers and 5 weeks of check-ins. All data is generated relative to today.

1. Open `/` and click **Try the demo** (`/demo`), or **Open the owner dashboard** to go straight in. The demo hub signs you in as owner, front desk or trainer in one tap (demo mode only), and links the entrance QR, walk-in QR, sample member pages and staff phones.
2. **Walk-in QR** (`/t/<token>`): enter a name and any Indian mobile number. Both consent boxes start unticked. Every number, known or not, gets the same answer: "Please show this at the desk." Tap **Demo: open the front desk**: the new lead and its pass code are under Walk-in leads, where **Check in** starts the free day. With the "updates" box ticked, a pass message is also prepared in the outbox.
3. **Entrance QR** (`/c/<token>`): on `/demo`, open a member's page. That links this browser to the member, as it would link their own phone. Tap **Demo: go to the entrance**, then **Check in as ...**: one tap. Expired members get a renew link instead, and frozen members are told when they can come back. A number typed at the entrance checks nobody in and only gets "Please show this at the desk."
4. **Staff sign-in** (`/login`): owner `+91 98110 00001`, front desk `+91 98110 00002`, trainer `+91 98110 00003`, all listed on the sign-in screen. Tap one: the OTP is shown on screen and filled in (demo mode). The demo staff phones are shared by every visitor, so they are rate-limited per IP, not per phone.
5. **Front desk** (`/desk`): live attendance (refreshes every 10 s), the new lead appears under Walk-in leads; check it in or sell a plan to convert it. Check members in, freeze, pass on a member's page link by WhatsApp, or add a new member.
   - **Sell or renew:** pick a plan and a start day, add a discount, free months or a due date, and take the money in one or two parts, such as cash and UPI. The total changes as you type, and the app asks once before it saves. Sell **Monthly** to a new person to see the ₹500 joining fee, which is charged once per person and can be waived. Front desk staff may give up to 10% off; more needs the owner.
   - **Dues** tab: everyone who owes money, in groups by how late they are. **Take payment** clears the oldest due first unless you pick another. The owner can **Write off** a due with a reason, and take that back on the member's page.
   - Every payment makes a numbered receipt (`/r/<token>`) that prints and can be passed on by WhatsApp. Tap a member's name for their page: plans with the deal that was made, dues, payments and receipts.
   - **Correct a payment** on the member's page. **Cancel** is for a wrong entry: the number stays, the receipt shows "Cancelled" and the money is due again. Front desk staff can cancel their own payment until midnight; the owner can cancel any. **Give back** is for a refund, owner only; the dues stay as they are, and a tax invoice gets a credit note. **What was changed** lists it all with names and reasons.
   - **Close day** (`/desk/close`): type the cash you started with, what you handed over and what you counted. The page shows what should be there and saves the difference as it is. Starting with other cash than your last count needs a note. UPI, card and bank payments are ticked against the bank app; lines not ticked are listed again the next day. After closing, that person cannot enter money for the day until the owner reopens it. The demo is shared, so if another visitor closed the day, reopen it as the owner or reset the demo.
   - **Collections** (`/owner/collections`, owner only): what was collected, given back and cancelled, by person and by way of paying, for a day or up to 92 days; discounts and free time given; every cash count with its difference; and every correction. The demo has a count from yesterday that is ₹100 short, and a payment cancelled today.
6. **Owner dashboard** (`/owner`): active members, expiring in 7 days, revenue this month, check-ins and the 14-day attendance trend, peak hours, and the at-risk list with Nudge / Call / Dismiss. **Prepare today's reminders** runs the renewal and dues automation.
7. **Messages** (`/owner/messages`): every WhatsApp message the app prepared, marked "Prepared (demo, not sent)", with consent-skipped messages marked too. Nothing leaves the app.
8. **Member page** (`/m/<token>`, a private link): opening it links the phone for one-tap check-in. Renew with a UPI intent link (`upi://pay?...`), "Demo: paid" simulates the payment, book a PT slot, and switch WhatsApp consent on or off.
9. **PT sessions** (`/pt`): book for a member, mark done / no-show, and see trainer commission for the month.
10. **Settings** (`/owner/settings`): gym details with the GST question, plans at their final price (length in months or days, joining fee), how much discount the front desk may give, printable QR sheet (`/owner/qr`), DPDP data export and erase, and demo reset. The demo gym keeps its name, address, UPI ID and WhatsApp number, because every visitor shares it. A gym that is not set up yet sees a checklist here and on the dashboard.
11. **Import members** (`/owner/import`, from Settings): tap **Use the sample list**, then **Check the rows**. The sample has two people on one phone, a plan the gym does not know, a short number and a number Excel turned into `9.811E+09`. Choose what the unknown plan is, fix a number in place, then **Add**. The rows left out can be downloaded as CSV, and **Undo** works for 24 hours. Do not paste real members into the demo.

## Features: built vs planned

| ID | Feature | Status |
|---|---|---|
| R2 | Entrance QR check-in from a linked phone, desk check-in, live attendance | Built (a typed number goes to the desk; desk confirmation cards and a changing code are planned) |
| R3 | Walk-in trial QR, consented phone capture, lead pipeline | Built (the desk checks walk-ins in) |
| R4 | Plans, sales with discount, joining fee and free time, GST only for gyms with a GSTIN, part-payments, dues list with due dates and write-offs, freeze, numbered receipts and tax invoices, cancelled payments, refunds with credit notes, day close and the owner's collections report | Built. An accountant must approve the tax invoice and credit note layout before a GST-registered gym uses it. A sale itself cannot be cancelled or changed yet, only its payments |
| R5 | WhatsApp renewal (T-7, T-3, T-0, T+3, T+10 win-back) and dues reminders with UPI link | Built, prepared in the outbox, not sent |
| R6 | Rule-based churn alerts and at-risk list with outreach log | Built |
| R7 | Owner dashboard: active, expiring, revenue, attendance trend, peak hours, leads | Built |
| R8 | DPDP consent (two separate opt-ins, notice version), opt-out, export, erase | Built |
| R9 | PT booking (desk and member self-booking), session sign-off, commission report | Built (PT packs and payment for PT not built) |
| R1 | Gym setup and member import | Built: gym details, GST question, starter plans from one monthly price, setup checklist, and import by paste or CSV with column matching, preview, fixing in place and undo (reading `.xlsx` files directly is not built) |
| R10-R20 | Class booking, diet plans, reviews, referrals, campaigns, challenges, turnstiles, multi-branch | Planned |

Integrations are adapters: `simulated` WhatsApp writes to the `outbox` table and sends nothing (rows are stored with the status `sent`, and people read "Prepared (demo, not sent)"); payments use free UPI intent links, confirmed at the desk (or by the demo button). No real API keys or third-party calls.

Contact: [repvault@craftlayer.store](mailto:repvault@craftlayer.store) (product), [hello@craftlayer.store](mailto:hello@craftlayer.store) (general), [licensing@craftlayer.store](mailto:licensing@craftlayer.store) (commercial licences). Company site: [craftlayer.store](https://craftlayer.store).

## Ideal customer (ICP)

| Attribute | Primary ICP | Secondary ICP |
|---|---|---|
| Business | Independent gym or studio, 1–2 branches | Boutique studios (yoga, Zumba, MMA, dance), 1–3 branches |
| Size | 150–800 active members, 3–15 staff | 50–250 members, 1–5 instructors |
| Location | Tier 1–3 cities in India | Same |
| Current tools | Paper register, Excel, WhatsApp groups, sometimes a basic gym app | Google Forms, Instagram DMs, UPI QR |
| Monthly fee per member | ₹800–₹2,500 (estimate) | ₹1,500–₹4,000 (estimate) |
| Buyer | Owner (often also head trainer) | Owner-instructor |

## Top features (P0 = in the 6–8 week MVP)

| Priority | Feature | Metric it moves |
|---|---|---|
| P0 | Entrance QR check-in (member phone or gym tablet), live attendance | Activation, retention |
| P0 | Walk-in QR: free trial pass with consented phone capture | Acquisition |
| P0 | Membership plans, dues tracking, GST invoices | Revenue |
| P0 | WhatsApp renewal and payment reminders with UPI/Razorpay link | Revenue, retention |
| P0 | Churn alerts from attendance drop (rule-based) | Retention |
| P1 | PT session booking, trainer commissions | Revenue (ARPU) |
| P1 | Diet and workout plans sent on WhatsApp/PWA | Retention |
| P1 | Google review funnel, referrals | Acquisition, referral |
| P2 | Challenges and leaderboards, streaks | Retention |
| P2 | Turnstile/door integration, multi-branch | Revenue (upsell) |

## Pricing (summary)

| Plan | INR / month | INR / year | USD / month |
|---|---|---|---|
| Starter (up to 150 members) | ₹999 | ₹9,999 | $11 |
| Growth (up to 500 members) | ₹1,999 | ₹19,999 | $23 |
| Pro (unlimited, 2 branches) | ₹3,499 | ₹34,999 | $40 |
| Chain (3+ branches) | from ₹2,499 per branch | custom | from $28 per branch |

Prices exclude 18% GST on the software fee. USD at ₹88 = $1 (estimate). Full detail in [docs/05-pricing-and-revenue.md](docs/05-pricing-and-revenue.md).

## Why RepVault wins

- **QR, not fingerprint.** No biometric hardware to buy and no biometric data to protect under DPDP.
- **WhatsApp-native.** Members already live on WhatsApp. Reminders and renewals happen there, not in an app nobody downloads.
- **Priced for Indian independents.** Below global tools ($75–$200 per month) and in the band of Indian tools (₹809–₹9,999 per month), but with churn and lead features most cheap tools lack. See [docs/04-market-research.md](docs/04-market-research.md).

## Documents

- [AGENTS.md](AGENTS.md): brief for AI agents
- [01 Product plan](docs/01-product-plan.md)
- [02 Problems and benefits](docs/02-problems-and-benefits.md)
- [03 Pros, cons, risks](docs/03-pros-cons-risks.md)
- [04 Market research](docs/04-market-research.md)
- [05 Pricing and revenue](docs/05-pricing-and-revenue.md)
- [06 Go-to-market and onboarding](docs/06-go-to-market-and-onboarding.md)
- Shared platform: [core/](https://github.com/craftLayer-studio/craftlayer-core/blob/main/README.md)

## Licence

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Personal, educational, research and non-profit use is free. **Any commercial use requires a paid licence or written permission from CraftLayer Studio.** See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).

Part of the [CraftLayer Products](https://github.com/craftLayer-studio/craftlayer-products) portfolio.
