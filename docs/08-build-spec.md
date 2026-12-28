# 08 Build spec: RepVault

> **Status, 29 December 2026:** the safety fixes that need no database change are done. Where this file says what the code does "today", it means the code before those fixes; the [README](../README.md) says what is built now. Features that need new tables are built on branch `next` and are not live:
>
> - Slice 2, gym setup and member import: on branch `next`, needs migration 0001.
> - Slice 3, sale, dues and receipts: on branch `next`, needs migration 0002. An accountant must approve the tax invoice layout before a GST-registered gym uses it.
> - Slice 4, corrections and day close: on branch `next`, needs migration 0003. "Allow once" and sale changes write log lines when slices 1 and 5 add them.
>
> The other features are not built yet.

This turns the findings in [07-deep-research.md](07-deep-research.md) into work. Every source link and access date is in 07. Numbers marked (estimate) are our own starting values and should sit in one place in the code, so they are easy to change.

Rules that apply to every feature:

- Money stays in integer paise. The server works out every total. Dates are Indian calendar days.
- Database changes only add. No column or row is removed. The one index that must be replaced is named in feature 2.
- No payment gateway and no WhatsApp provider exist yet. Payments are cash, UPI, card or bank transfer recorded by staff. Messages are `wa.me` links that staff tap.
- The app never says "sent", "delivered" or "paid" unless a person confirmed it.

## Gap table

| # | Need | Evidence | What our code does today | Gap | Priority |
|---|---|---|---|---|---|
| 1 | Member data safe at the wall QR | [Attendance machines and QR](07-deep-research.md#attendance-machines-and-qr) | `src/app/api/public/checkin/route.ts` accepts any typed phone, returns `memberUrl` and sets a 180-day cookie | A stranger can open a member's private page | Must |
| 2 | Stop shared check-ins | Same | Fixed QR token in `orgs.checkin_token`; no photo, code or staff step | Anyone can check in for anyone | Must |
| 3 | Frozen members stay out | [How the money side really works](07-deep-research.md#how-the-money-side-really-works) | `src/server/store/checkins.ts` blocks only expired and upcoming | A frozen member trains and still gets the days back | Must |
| 4 | Bring in the member list | [The first hour](07-deep-research.md#the-first-hour) | None. `customers.source` has `import`, used only by the seed. `src/domain/churn.ts` counts idle days from joining when there are no check-ins | No import, and imported members would all look at risk on day one | Must |
| 5 | Gym details and GST status | [Rules and tax](07-deep-research.md#rules-and-tax) | Read-only in `src/components/SettingsApp.tsx`; GST is added even when `orgs.gstin` is empty | Unregistered gyms would charge GST | Must |
| 6 | Every due is visible and can be collected | [Where money leaks](07-deep-research.md#where-money-leaks) | `src/server/store/roster.ts` adds dues from all memberships; `recordPayment` in `src/server/store/memberships.ts` accepts only the current one's. `src/server/store/dashboard.ts` and `automations.ts` skip expired members | Desk shows a sum that it then refuses, and expired members' dues vanish | Must |
| 7 | Admission fee, discount, "12+2", due date | [How the money side really works](07-deep-research.md#how-the-money-side-really-works) | `sellMembership` charges plan price plus GST only | Real offers cannot be recorded | Must |
| 8 | Receipt or tax invoice to show and share | [Rules and tax](07-deep-research.md#rules-and-tax) | `nextInvoiceNo` in `src/server/store/org.ts` makes one number per payment, prefix `RV-`; a first sale sends a welcome text with no receipt number | No page, tax split or service code | Must |
| 9 | Fix mistakes, refund, see who collected | [Where money leaks](07-deep-research.md#where-money-leaks) | `payments.recorded_by` is stored, never reported. No void, refund or log | No control over staff cash | Must |
| 10 | Freeze rules people really use | [How the money side really works](07-deep-research.md#how-the-money-side-really-works) | `freeze` in `src/domain/membership.ts`: from today, up to 30 days, one stored | No early restart, history or limit by plan. An early renewal is not moved, so days are lost | Must |
| 11 | Extend, upgrade, transfer, cancel | Same | None | Staff would sell a wrong plan to fake it | Must |
| 12 | Reminders that reach people | [What owners say](07-deep-research.md#what-owners-say), 21 | `outbox` rows are marked `sent`, but nothing leaves. `wa.me` exists only for leads. `automations.ts` finds the plan by name, else quotes the first plan's price | The core promise does not work for a real gym, and an old plan gets a wrong price | Must |
| 13 | Member says "I have paid" | Same, 12 | `/api/public/member/[token]/pay` works for demo gyms only | No route for real UPI payments | Must |
| 14 | PT packs with a visible balance | Same, 18 | `src/server/store/pt.ts`: single sessions, no payment, only staff mark them | Second notebook remains | Should |
| 15 | Batches, roll call, guardian consent for under-18s | [Batches or classes](07-deep-research.md#batches-or-classes) | None | Studios cannot run their day, and no parent consent is recorded for children | Must for studios, Should for gyms |
| 16 | One phone for a family | [What import files contain](07-deep-research.md#what-import-files-contain) | Unique index on gym and phone | A couple or two children cannot be stored | Should |
| 17 | Work beside a fingerprint machine | [Attendance machines and QR](07-deep-research.md#attendance-machines-and-qr) | None | Door locks stay separate | Later |
| 18 | Single-class booking, waitlist | [Batches or classes](07-deep-research.md#batches-or-classes) | None | Bigger studios will ask | Later |

## Build next

Order matters. Features 1 and 2 come first because no real member data should enter before the QR leak is closed. Features 3 and 4 make the money right. Features 5 to 8 widen what a gym can run.

### 1. Safe check-in with a desk card
**Story:** As a desk person, I see a large card with the member's name and paid-up status the moment they check in, so nobody trains on a friend's membership. **Moves:** retention (clean attendance data) and activation. **Rules:**
- A phone number typed at the wall QR never checks anyone in, never sets a cookie, and never returns a name, link or dues. The reply is the same for a known, unknown or expired number: "Please show this at the desk."
- It creates a check-in request, for members and trial visitors, that lives for 10 minutes (estimate). Staff tap Confirm or Reject. A check-in row is written only on Confirm.
- A member links a phone by opening their own link, which staff send by `wa.me`. The phone then holds a device token, not the member's page token. One active phone per member; linking a new one ends the old one.
- Two modes per gym. "Desk confirms" is the default. "Changing code" lets a linked phone check in alone by scanning the QR on the desk screen. That code changes every 30 seconds, and the current and previous code both work.
- Status decides the card: active is green, expiring or dues is amber, expired or frozen is red. Colour always comes with a word.
- Frozen, expired and upcoming members are blocked. Staff can "Allow once" with a reason, which is logged. Grace days after expiry: 0 to 7, default 0 (estimate).
- A repeat scan inside 3 hours shows "Already checked in". A later one shows "Second visit today" and counts as one attendance day. Two members checked in from one phone within 10 minutes (estimate) puts both on the owner's "Please check" list.
- A photo is optional, needs the member's agreement, and is seen by staff only. No fingerprint or face template is ever stored.
- **Data:** new `check_in_requests` (id, org_id, customer_id nullable, phone, status, created_at, expires_at, decided_by, decided_at); new `member_devices` (id, org_id, customer_id, token_hash, linked_at, last_seen_at, revoked_at); add `orgs.checkin_mode`, `orgs.checkin_secret`, `orgs.grace_days`; add `check_ins.device_id`, `check_ins.confirmed_by`, `check_ins.override_reason`; add `customers.photo_key`.
- **Screens:** wall QR page, desk screen with live cards and requests, desk display with the changing code, "Linked phone" row on the member profile.

**Acceptance checks**
1. Posting a real member's phone to the public check-in route returns the same body as an unknown phone, with no cookie, name or link.
2. The rotated code from 90 seconds ago is refused; the code from 20 seconds ago is accepted.
3. A frozen member is refused, and "Allow once" without a reason fails.
4. Linking a second phone makes the first phone's token fail.
5. An unconfirmed request older than 10 minutes cannot be confirmed and never appears in attendance or churn counts.

### 2. Gym setup and member import
**Story:** As an owner, I paste my Excel list and see my own gym in the app within the hour. **Moves:** activation. **Setup rules:**
- The owner edits gym name, address, UPI ID, WhatsApp number, GST registered yes or no, GSTIN and a receipt prefix of up to 4 letters.
- GST registered "no": every sale has 0% GST and the paper is a plain receipt. "Yes": a 15-character GSTIN is required and new plans default to 5%.
- Plan price is the final amount the member pays. The server works out the base as `round(final x 10000 / (10000 + gst_bp))` and the tax as final minus base, so ₹1,600 stays ₹1,600.
- Plan length can be in months. One month from 15 January ends on 14 February. If the matching date does not exist, the last day of that month is the last valid day, so 31 January plus one month ends on 28 February (29 in a leap year).

**Import rules:**
- Input is a CSV file or cells pasted from Excel or Google Sheets. Limit 2,000 rows (estimate; the target gym has up to 800 members). Reading `.xlsx` files directly comes later.
- Headers are matched without regard to case, spaces or symbols. The owner can fix a wrong match from a list. "Amount Due" with no balance column is unclear, so the screen asks whether it means the fee or the balance.

| Field | Headers we accept | Needed | Format |
|---|---|---|---|
| Name | Name, Member Name | Yes | 1 to 80 characters |
| Mobile | Phone Number, Mobile Number, Mobile, Contact | Yes | 10-digit Indian number, with or without +91, 91 or 0 |
| Plan | Plan, Plan Name, Membership Plan | Yes | Matched to a plan by name |
| End date; Start date | Expiry Date, End Date, Valid Till; Start Date, Join Date | End date, or start date plus a plan length | YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD-MMM-YY; always day first |
| Fee; Paid; Balance | Plan Fee (INR), Amount Due; Paid Amount (INR), Amount Paid; Pending Due (INR), Balance, Dues | No | Rupees; ₹ and commas allowed. If the three disagree, the row needs fixing |
| Member code; Batch; Notes | Member ID, Member Code; Batch, Slot; Notes | No | Kept and searchable. Batch is linked once feature 8 exists |

- Gender, address, date of birth and ID numbers are ignored, and the screen says so. We do not collect what we do not use.
- Each row is separate: "Ready", "Needs fixing" or "Already here". Ready rows can be imported while others wait. A number that Excel turned into `9.88E+09` gets its own plain message.
- Unknown plan names are listed once. The owner maps each to a plan or keeps it as an old plan that cannot be sold. Same phone, same name: the row with the later end date is the membership. Same phone, different name: both are kept as family members.
- Imported fee and paid figures are opening balances. They create no receipt and never count in collections. Import sends no message and gives no marketing consent. The owner ticks "These members gave me this number for membership messages", and the app stores who ticked it and when. The first message to each member carries the privacy notice and the opt-out link.
- At-risk rules ignore an imported member for 14 days (estimate). After that, idle days count from the import date or last check-in, whichever is later.
- The owner can undo an import for 24 hours (estimate). Rows with a payment, check-in or sale since then stay, and are listed.
- **Data:** new `import_batches` (id, org_id, staff_id, file_name, row_count, ok_count, error_count, status, consent_statement_at, created_at, undone_at); new `import_rows` (id, batch_id, org_id, row_no, raw, status, error, customer_id), with `raw` cleared after 30 days (estimate); add `customers.imported_at`, `customers.member_code`, `customers.family_no` (default 0); add `memberships.is_opening`; add `plans.final_price_paise`, `plans.duration_months`; add `orgs.gst_registered`, `orgs.receipt_prefix`. Replace the unique index on (org_id, phone) with (org_id, phone, family_no). No data is lost.
- **Screens:** setup checklist, plan form with final price, import page (paste or upload, match columns, fix rows, done), undo bar.

**Acceptance checks**
1. A 300-row paste with 7 bad phones imports 293 members and lists 7 rows with a reason each.
2. `05/01/2027` is read as 5 January 2027.
3. After import, the outbox, collections total and at-risk list are all empty.
4. Two people with one phone both exist, and a desk search by that phone shows both.
5. A gym marked unregistered sells a ₹1,000 plan for exactly ₹1,000, with no GST on the receipt.
6. Undo removes untouched members and keeps the one who has paid since.

### 3. Sale, dues and receipts
**Story:** As a desk person, I record the deal we really made, take part of the money, and the balance stays visible until it is paid. **Moves:** revenue. **Rules:**
- A sale has: plan, start date (up to 7 days back or 30 days ahead, estimate), admission fee, discount in ₹ or %, bonus days or months, amount paid now, and a due date for the rest.
- Admission fee comes from the plan, is charged once per person, and can be waived. Bonus time is stored apart from plan time, so "12+2" shows as 12 months plus 2 free.
- Desk staff can discount up to 10% (estimate, owner sets it). More needs the owner.
- If money is left to pay, a due date is required, 7 days ahead by default (estimate) and never after the membership ends. A sale can take two payment lines, for example ₹2,000 cash and ₹1,000 UPI. Modes are cash, UPI, card and bank transfer.
- Dues belong to a person. The figure is the sum over every membership and pack, current or expired: total, minus paid, minus written off. One function supplies the desk, dashboard, check-in card, member page and reminders.
- A later payment clears the oldest due first. Staff can choose another. Overpaying is refused. The dues list has three groups by days past the due date: 1 to 7, 8 to 30, over 30 (estimate). The owner can write off a due with a reason.
- Paper: an unregistered gym gives a receipt per payment. A registered gym gives one tax invoice per sale for the full value, and a receipt per payment. Numbers run without gaps per kind and financial year (April to March), such as `IRON2627-000123`, and stay within 16 characters (our understanding of the current rule; the accountant must confirm).
- The tax invoice shows GSTIN, service code (default 999723, editable), taxable value after discount, central tax and state tax. An accountant must approve the layout before a registered gym uses it. Old receipts keep the plan name and price they were issued with.
- **Data:** add to `memberships`: `admission_paise`, `discount_paise`, `discount_reason`, `bonus_days`, `due_on`, `gst_bp`, `taxable_paise`, `written_off_paise`, `sold_by`; add `plans.admission_paise`; new `payment_allocations` (id, org_id, payment_id, membership_id, pt_pack_id, amount_paise), filled from existing payments; new `documents` (id, org_id, kind, number, fin_year, customer_id, membership_id, payment_id, taxable_paise, cgst_paise, sgst_paise, total_paise, service_code, public_token, issued_at, cancelled_at); new `document_counters` (org_id, kind, fin_year, last_no). `payments.mode` also takes `bank`.
- **Screens:** sale panel with a live total, dues list, receipt page that prints and shares by `wa.me`.

**Acceptance checks**
1. A member with ₹500 due on an expired plan and ₹1,000 on the current one pays ₹1,200. The old plan reaches ₹0 and ₹300 remains.
2. The dashboard dues total equals the sum of every member's dues, including expired members.
3. A 12-month plan with 2 bonus months from 1 January 2027 ends on 29 February 2028.
4. A desk login giving 15% off is refused; the owner is allowed.
5. Two sales at the same moment get different, consecutive numbers, and renaming a plan does not change an old receipt.

### 4. Corrections and day close
**Story:** As an owner who is not always there, I can see who took what, and whether the cash matches. **Moves:** retention and revenue. **Rules:**
- Nothing is deleted. A wrong payment is cancelled with a reason; its number stays and shows "Cancelled". Desk staff can cancel their own entry the same day. After that only the owner can.
- Refunds are owner only, up to the amount paid, with mode and reason. A refund against a tax invoice makes a credit note.
- Day close, per person and per gym: opening cash, plus cash taken, minus cash refunds, minus cash handed to the owner, gives expected cash. Staff type the counted cash. The difference is shown and saved. It is never hidden or corrected.
- UPI, card and bank lines are listed to tick against the bank app. Unticked lines carry to the next day. A closed day is locked for desk staff. The owner can reopen it with a reason.
- The owner report shows, by staff and mode: collected, cancelled, refunded, discounts given and cash differences.
- Every sale change, cancel, refund, discount over the limit, write-off, "Allow once" and reopen writes a log line that nobody can edit.
- **Data:** add to `payments`: `status`, `cancelled_by`, `cancelled_at`, `cancel_reason`, `matched_at`; new `refunds` (id, org_id, payment_id, amount_paise, mode, reason, staff_id, created_at); new `day_closes` (id, org_id, staff_id, day, opening_paise, expected_paise, counted_paise, handed_over_paise, note, closed_at, reopened_at); new `audit_log` (id, org_id, staff_id, action, entity, entity_id, before, after, reason, created_at).
- **Screens:** "Close my day", owner collections report, history tab on the member profile.

**Acceptance checks**
1. Opening ₹500, cash sales ₹4,000, refund ₹300, handed over ₹2,000 gives expected cash of ₹2,200.
2. Cancelling a payment raises the member's dues by the same amount and leaves no gap in numbering.
3. Desk staff cannot cancel yesterday's payment or issue a refund.
4. The report's total by staff equals the total by mode for the same day.

### 5. Membership changes
**Story:** As an owner, I handle a wedding, an injury, an upgrade or a move without inventing a fake sale. **Moves:** retention. **Rules:**

| Change | Who | Rule |
|---|---|---|
| Freeze | Desk within limits, owner beyond | Starts from 7 days back to 30 days ahead (estimate). Limit in days by plan length, default 2 freezes. Refused if the member checked in on those days. Optional fee, default ₹0 |
| Restart early | Desk | The end date moves out only by the days really used |
| Extend | Owner | 1 to 60 days (estimate) with a reason. Can be done for all active members at once, for example when the gym was shut for 3 days |
| Upgrade | Desk | Used value is price x used plan days / plan days, where price is after discount and without the admission fee. Credit is paid minus used value, never below ₹0. Credit pays part of the new plan |
| Transfer | Owner | Dues must be ₹0. Remaining days move to a person with no current plan. Once per membership (estimate). Optional fee, default ₹0 |
| Cancel | Owner | Ends today. The screen suggests the same unused value as a refund. The owner can change it, with a reason |

- Any change to an end date moves an already bought renewal by the same number of days. Two memberships never overlap.
- Upgrade example: ₹3,000 for 90 days, fully paid, 30 days used. Used value ₹1,000, credit ₹2,000. A ₹10,000 yearly plan then costs ₹8,000 today. If less was paid than used, the difference stays due.
- Bonus days carry no money value. Credit is not counted as new collection. For a medical freeze we store "medical" only, with no papers or diagnosis.
- **Data:** new `membership_events` (id, org_id, membership_id, type, from_day, to_day, days, amount_paise, reason, staff_id, created_at, reversed_at); add to `memberships`: `closed_as`, `closed_at`, `closed_value_paise`, `moved_from_id`; add to `plans`: `max_freeze_days`, `max_freezes`, `freeze_fee_paise`.
- **Screens:** "Change membership" sheet on the member profile, with the new end date and money shown before saving; bulk extend in Settings.

**Acceptance checks**
1. Freezing 10 days with a renewal already bought moves both end dates by 10, with no overlap.
2. A 15-day freeze restarted after 6 days adds 6 days, not 15.
3. The upgrade example above asks for exactly ₹8,000.
4. A transfer with ₹1 due is refused.
5. A third freeze is refused for desk staff and logged when the owner allows it.

### 6. One-tap reminders and "I have paid"
**Story:** As a desk person, I clear today's reminders from one list, and UPI payments come back to me to confirm. **Moves:** revenue and acquisition (trial follow-up). **Reminder rules:**
- "Today" lists people in this order: plan ends today, dues late, plan ends in 3 days, plan ends in 7 days, plan ended 3 days ago, trial yesterday, at risk, plan ended 10 days ago (win-back).
- Each row opens WhatsApp with the text ready. Back in the app, staff tap "Sent" or "Skip". Until then the row says "Opened".
- One message per person per day. A renewal and a due go in one text. Dues reminders fall 3, 7 and 14 days after the due date, for expired members too.
- No service consent means no row. Offers and win-back also need marketing consent. A row left for 3 days (estimate) drops off. The amount comes from the member's plan by id. If that plan is no longer sold, the text gives no price and says "ask us for the current plans".
- Two texts per reminder: English, and Hindi in English letters. The gym picks a default.

**Payment claim rules:**
- The member page shows the exact amount, a UPI link and a QR. After paying, the member taps "I have paid" and can add the UPI reference.
- A claim is "waiting" until staff choose "Confirm" or "Not received". Only Confirm records the payment and extends the plan. The member sees which state it is in.
- One open claim per member. The price is held for 72 hours (estimate), then the claim lapses. A reference used before is flagged.
- **Data:** `outbox.status` also takes `queued`, `opened`, `sent_by_staff`, `skipped`, `lapsed`; add `outbox.staff_id`, `outbox.acted_at`, `outbox.lapses_at`; new `payment_claims` (id, org_id, customer_id, kind, plan_id, membership_id, amount_paise, reference, status, created_at, lapses_at, decided_by, decided_at, payment_id).
- **Screens:** Today list, claims tab with a count, pay card on the member page.

**Acceptance checks**
1. Running the daily job twice makes one row per person.
2. A member with a due and a renewal on the same day gets one row holding both amounts.
3. No row reads "Sent" until staff tap it.
4. A claim alone does not change the end date, dues or collections. Confirming does, once, even on a double tap.
5. A member who withdrew marketing consent has no win-back row.

### 7. PT packs with member sign-off
**Story:** As a member, trainer or owner, I see the same number of sessions left. **Moves:** ARPU for the gym, retention for us. **Rules:**
- A pack has a trainer, 1 to 100 sessions (estimate), a price and an end date. Unused sessions lapse on the end date unless the owner extends. It is sold like a membership, so part payment, dues and receipts work the same way.
- Booking reserves a session. "Done" uses it. Bookings cannot exceed what is left. Cancelling 4 hours or more before (estimate) returns it. A no-show uses it if the gym's setting says so, default yes (estimate).
- When the trainer marks "Done", the member is asked to confirm. They tap "Yes" or "This did not happen". After 48 hours (estimate) with no answer it becomes "Not disputed", never "Confirmed by member". A member without a smartphone can confirm at the desk with someone other than the trainer.
- Trainer share uses the pack price before GST, divided by sessions, times the trainer's rate. The report shows earned, and payable in line with how much of the pack is paid. Disputed sessions are held.
- **Data:** new `pt_packs` (id, org_id, customer_id, trainer_id, sessions_total, total_paise, paid_paise, gst_bp, starts_on, ends_on, due_on, status, created_at); add to `pt_sessions`: `pack_id`, `signoff`, `signoff_by`, `signoff_at`, `dispute_note`.
- **Screens:** sell pack, pack card on the member page and profile, trainer's day list, trainer payout report.

**Acceptance checks**
1. A pack of 12 with 9 done and 3 booked refuses another booking.
2. A disputed session is left out of the payable share until the owner decides.
3. A ₹12,000 pack of 12 with 0% GST, half paid, at 50% share, with 4 sessions done: earned ₹2,000, payable ₹1,000.
4. A trainer cannot confirm their own session for the member.

### 8. Batches and class counts
**Story:** As a dance, yoga or martial-arts studio, I know who belongs in the 6 pm batch and who came. **Moves:** acquisition (opens studios) and retention. **Rules:**
- A batch has a name, days of the week, start and end time, trainer and capacity. A member can be in up to 3 batches (estimate), with a start date.
- Adding someone to a full batch needs the owner. The count reads "18 of 20".
- Roll call lists today's members. One tap marks present. A QR check-in from 30 minutes before the start until the end (estimate) marks the batch by itself. One visit is never counted twice. Marking a past class is allowed for 7 days (estimate) and is logged.
- A plan can hold a class count, such as 8 classes in a month. Each class attended uses one. At zero the desk card says "No classes left".
- Under-18s need a guardian's name, phone and consent. They get no offers and no at-risk scoring. Messages go to the guardian.
- **Data:** new `batches` (id, org_id, name, days, start_min, end_min, trainer_id, capacity, active); new `batch_members` (id, org_id, batch_id, customer_id, from_day, to_day); add `check_ins.batch_id`, `plans.session_limit`; add `customers.is_minor`, `customers.guardian_name`, `customers.guardian_phone`.
- **Screens:** batch list, roll call for phones, batch picker in the sale panel and import.

**Acceptance checks**
1. A QR check-in at 5:45 pm marks a 6 pm batch member present once, even if the trainer also taps.
2. The ninth class on an 8-class plan is stopped, with "Allow once" for staff.
3. An under-18 cannot be saved without guardian consent and never appears in the at-risk list.
4. A desk login cannot push a batch over capacity.

## First-hour setup for a real business

Target: a 300-member gym is live in 60 minutes (estimate; time it with three owners).

| Step | Minutes (estimate) | What the owner does | What is already filled in |
|---|---|---|---|
| 1 | 5 | Gym or studio type, name, UPI ID, WhatsApp, GST yes or no | Hours 5:30 am to 10 pm, weekends 6 am to 8 pm (sourced, one gym) |
| 2 | 10 | Type the monthly price, adjust the rest | Plans below |
| 3 | 20 | Paste the member list, match columns, fix rows | Header matching and a sample file |
| 4 | 5 | Look at expiring members and dues; correct any that look wrong | Built from the import |
| 5 | 5 | Print the wall QR or open the desk display | A4 sheet |
| 6 | 10 | Take one real payment, share the receipt, send one real reminder | |
| 7 | 5 | Add desk staff and trainers | Roles |

| Default | Gym | Studio | Basis |
|---|---|---|---|
| Monthly price | ₹1,000 | ₹1,400 | OkCredit example; Rijs Dance Academy |
| 3 months | 2.8 x monthly | 2.8 x monthly | Rijs: ₹3,900 against ₹1,400. Rounded to ₹100 |
| 6 months | 5.4 x monthly | 5.4 x monthly | Rijs: ₹7,500 against ₹1,400 |
| 12 months | 9 x monthly | Off | (estimate) |
| Class plan | Off | 8 classes a month | Delhi Dance Academy weekend batch |
| Day pass or drop-in | ₹100 | ₹500 | Gym (estimate); studio from Delhi Dance Academy |
| Admission fee | Off | Off | (estimate) amounts vary too much to guess |
| Offers | Off; ready-made 3+2, 6+2 and 12+2 | Off | Burn Gym Panchkula |
| Freeze days | 1 month 0; 3 months 5; 6 months 15; 12 months 30 | Same | cult.fit; the 1-month value is an (estimate) |
| GST | 5% if registered, else 0% | Same, with a note to ask an accountant | Notification 15/2025; dance and martial arts are unsettled |
| Batches | None | 7 am, 8 am, 6 pm and 7 pm, one hour, 20 places | (estimate) |
| PT session price | ₹800 | Off | (estimate) within AskFitness's ₹600 to ₹1,200 |
| Trainer share | Blank, must be entered | Blank | Sources run from 40% to 70% |

What we need from the shared foundation, without specifying it here:

- Trial must allow a full import. Count active members for plan limits, not old or imported expired ones.
- Phone login for desk staff and trainers, with a role that hides collections from trainers, and a long-lived, view-only session for the desk display.
- Private file storage for photos, and a daily scheduled job on Indian time.
- Privacy notice text for imported members and for guardians.

## Not now

| Left out | Why |
|---|---|
| Door lock, turnstile, eSSL link, stored fingerprints or faces | Needs hardware on hand and support we cannot give yet. Rivals' own pages show it is fragile, and storing biometrics is a legal risk. First sell "works beside your machine". Revisit when 5 paying gyms ask (estimate) |
| Location check at the door | Accuracy limits. The desk card and changing code do more |
| Single-class booking and waitlists | Batches cover the first studios. Build after 5 studios ask (estimate) |
| Payment gateway, auto-pay, WhatsApp Business sending | No accounts exist. Claims and the Today list work now, and become automatic later with the same rules |
| Native phone apps | The web app covers member, desk and owner. Rivals' reviews show app login is a support burden |
| Diet plans, workouts, shop stock, payroll | Not where money leaks. They widen support |
| Predictive churn scoring | The rules in `src/domain/churn.ts` are enough until real attendance exists |
| Many branches with shared membership | Target is 1 or 2 branches. Keep separate gyms under one owner first |
