# 07 Deep research: RepVault

Who this is for: whoever decides what gets built next. It covers independent gyms, yoga, functional, dance and martial-arts studios in India with 1 or 2 branches and 150 to 800 members. The build list that follows from it is in [08-build-spec.md](08-build-spec.md).

How to read the evidence:

- Every link was accessed 2026-12-29.
- "(snippet only)" means we saw the claim in a search result but could not open the page. Treat it as weaker.
- "(vendor)" means the source sells gym software, so it has a reason to say it.
- "(estimate)" means our own judgement, with the reason given.
- We spoke to no owners. The owner voices here are public Google Play and Techjockey reviews.

## What we learned in ten lines

1. The market moved. Indian tools at ₹299 to ₹999 a month now offer unlimited members, QR, WhatsApp, dues and, in some cases, biometric devices. Our ₹999 for 150 members is no longer cheap ([Competitors](#competitors)).
2. GST on gym services is 5% without input credit from 22 September 2025. This is now confirmed from the official notification, and a registered gym cannot choose 18% instead ([Rules and tax](#rules-and-tax)).
3. Many small gyms are below the GST threshold and must not charge GST at all. Our code adds GST even when no GSTIN is set.
4. QR check-in replaces the fingerprint machine for attendance where a person sits at the desk. It does not replace a locked door. Sell it beside the machine, not against it.
5. Our wall QR has a privacy hole. Anyone who types a member's phone number gets that member's private page. This must be fixed before a real gym uses the product.
6. Owners' loudest complaints are about support that does not answer, price rises at renewal, lost data and login codes that never arrive. Features come second.
7. Dues are where trust is won or lost. Our desk screen shows old dues that staff cannot collect.
8. Real sales include admission fees, discounts and "12+2 months" offers. Our sale screen supports none of them.
9. Import decides whether an owner stays past day one. We have no import. The cheapest rival does not allow import during its trial.
10. Studios need batches (a fixed time slot with a trainer and a roll call) in the first release. They do not need class booking with waitlists yet.

## A day in the business

### Who does what

| Time | What happens | Who | Tool today |
|---|---|---|---|
| Opening, about 5:30 am | Unlock, first members arrive | Trainer or desk | Paper register or fingerprint reader |
| 6 am to 9 am | Morning rush, check-ins, first renewals of the day | Desk, trainers | Reader, register, UPI sticker, cash drawer |
| Late morning | Quiet hours, calls to people who did not renew, walk-in enquiries | Desk or owner | Phone, WhatsApp, Excel |
| 5 pm to 10 pm | Evening rush, trials, new joins, personal training | Everyone | Same |
| Closing | Count cash, look at the UPI app, note who has not paid | Owner or manager | Notebook |

Sources for the table:

- One Delhi gym opens 5:30 am to 10 pm on weekdays and 6 am to 8 pm at weekends ([Aulter Fitness terms](https://aulter-fitness.pages.dev/terms)).
- Exercise in India peaks at about 6.30 am, from the government's Time Use Survey 2024 as quoted by [OkCredit](https://okcredit.in/blog/how-to-start-gym-business/).
- A desk job advert lists check-ins, calls, renewals and billing ([Foundit](https://www.foundit.in/job/front-desk-receptionist-the-world-gym-fitness-centre-indore-37867698), snippet only).
- The evening rush hours and the closing routine are an (estimate) from the opening hours and the collection problems below. Check them with real owners.

### Money in and out of a small gym

| Item | Figure | Source |
|---|---|---|
| Basic gym fee | ₹700 to ₹1,200 a month | [OkCredit](https://okcredit.in/blog/how-to-start-gym-business/) |
| Air-conditioned gym fee | ₹1,200 to ₹2,000 a month | Same |
| Premium gym fee | ₹3,000 to ₹6,000 a month | Same |
| Trainer salary | ₹15,000 to ₹30,000 a month | Same |
| Payroll in a tier-2 city | ₹40,000 to ₹80,000 a month | Same |
| Break-even example | About 200 paying members at ₹1,000 to cover ₹2 lakh fixed cost | Same |
| Annual plan at a Mumbai gym | ₹10,000 | [Free Press Journal](https://www.freepressjournal.in/mumbai/mumbai-mulund-gym-owner-trainer-booked-for-cheating-205-members-of-20-lakh-after-sudden-shutdown) |
| Dance studio, Delhi | ₹3,500 a month, ₹9,300 a quarter; weekend batch of 8 classes ₹3,000; trial ₹300; drop-in ₹500 | [Three Best Rated](https://threebestrated.in/delhi-dance-academy-dance-schools-delhi-dl-DH96Y) |
| Dance studio, neighbourhood | ₹1,400 a month, ₹3,900 for 3 months, ₹7,500 for 6 months; Tuesday and Thursday batch ₹800 | [Rijs Dance Academy](https://rijsdanceacademy.pages.dev) |

### Season

- January is the big month. The owner of Gold's Gym Bengaluru sees 35% to 40% more joins in January. A second Bengaluru gym head says May and September follow closely. Amaresh Ojha of Gympik names July and August ([Deccan Herald](https://www.deccanherald.com/india/karnataka/bengaluru/fitness-mania-peaks-in-jan-792547.html)).
- The same article quotes Mr Ojha on what follows: "We see 50 per cent of those who joined in January, drop out by February, another 20 per cent in March and the remaining 30 per cent stay throughout the year".
- A vendor study of 142 chains puts the January loss lower, at 40% by the end of March ([AskFitness](https://askfitness.pages.dev/blog/why-indian-gyms-churn), vendor). The two sources disagree on the size. Both put heavy losses in the first three months.
- OkCredit's summary of the trap: "Signing 40 new members in a month while 45 quietly lapse leaves you poorer than the sales register suggests" ([OkCredit](https://okcredit.in/blog/how-to-start-gym-business/)).

### Where money leaks

| Leak | Evidence | What stops it |
|---|---|---|
| Staff take fees into their own account | A Bengaluru gym manager was accused of diverting about ₹23 lakh, "in cash and through digital payments to his personal bank account" ([Deccan Herald, 2023](https://www.deccanherald.com/city/bengaluru-crime/bluru-gym-manager-accused-of-swindling-rs-23-lakh-1214018.html)) | Numbered receipts, collector name on each payment, daily cash count, member sees every payment on their own page |
| Old balances are forgotten | A rival sells the fix: "Pending dues are tracked across every plan, so old balances never get lost" ([GymDesk by R S Labs](https://play.google.com/store/apps/details?id=com.rslabs.gymdesk), vendor) | One dues total per person across all memberships |
| Expired members keep training | "knows nothing about who has paid" is how one vendor describes the software that ships with fingerprint readers ([CoachFit](https://www.coachfit.in/features/biometric-attendance), vendor) | Paid-up status on the desk screen at check-in |
| Trials nobody calls back | "A free trial or day pass converts if, and only if, somebody at the desk follows up the next day." ([OkCredit](https://okcredit.in/blog/how-to-start-gym-business/)) | A follow-up list for the next morning |
| Session counts in a second notebook | "we have to keep another book to record the number of sessions used or consumed" ([review](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=0d47741b-be24-4708-998d-f6d19d18898e)) | Personal-training packs with a visible balance |

### Attendance machines and QR

**How owners use the machine.** The reader sits by the door. Staff enrol a finger or face, and the reader keeps a list of punches. One vendor says "Nearly every Indian gym already has a fingerprint terminal by the door. It usually came with software that runs on one Windows machine, exports a spreadsheet, and knows nothing about who has paid." ([CoachFit](https://www.coachfit.in/features/biometric-attendance), vendor). We found no independent count of how many gyms own one.

**What it costs.** An eSSL X990 fingerprint reader is listed at ₹11,999 ([IndiaMART](https://m.indiamart.com/proddetail/essl-fingerprint-x990-access-control-2856551011491.html), snippet only). Tripod turnstiles run about ₹35,000 to ₹1,50,000 ([IndiaMART](https://m.indiamart.com/impcat/tripod-turnstile.html), snippet only). A small gym usually has the reader and not the turnstile (estimate, from the price gap).

**Where it fails.**

- Linking to software is patchy. Okfit's own page says its eSSL link is "partially integrated" with "Manual entry required" ([Okfit](https://okfit.in/gym-management-software-with-biometric-integration)). Its July 2026 blog claims real-time sync ([Okfit blog](https://okfit.in/blog/okfit-vs-gymforce-facts)). The two pages disagree.
- One Traqade customer wrote "Integration to Biometric system took longer than expected." ([Techjockey](https://www.techjockey.com/reviews/traqade-gym-management-software)).
- Forcing a face or finger scan is a legal risk. An advocate describes a Pune club that made face scans compulsory with no other option ([Sudhir Rao](https://sudhirrao.com/insights/forced-to-submit-biometrics-gym-membership)).

**Is QR a real substitute?**

| Situation | QR at a staffed desk | Fingerprint or face reader |
|---|---|---|
| Know who came, and who stopped coming | Yes | Yes, if the data ever leaves the machine |
| Show who has not paid, at the moment they walk in | Yes | Only when linked to the fee software |
| Lock the door on a member who has not paid | No | Yes, with a relay or turnstile |
| Unstaffed or 24-hour gym | No | Yes |
| Stop a friend using the membership | Only with the steps below | Mostly |
| Start on day one with no hardware | Yes | No |

Verdict: it is a hard sell as "throw away your machine". It is an easy sell as "keep your machine for the door, use this for fees and follow-up". A vendor that sells both says QR suits one site with a front desk, and biometric suits shared check-ins, 24-hour access and many branches ([Kore](https://koreapp.fit/blog/qr-vs-biometric-attendance-for-gyms), vendor).

**What stops one member letting a friend in?** With a printed QR, nothing. Kore says it plainly: "The biggest weakness is simple: QR can be shared." These steps help, in order of value for the effort:

1. A person looks. Kore again: "Even a simple “hello + name” check reduces misuse dramatically." The desk screen should show the name in large text, a photo if the member agreed to one, and paid-up status.
2. One phone per member. The member's phone is linked once, by a link sent to their own number. A typed phone number alone never checks anyone in.
3. A code that changes. CoachFit shows a four-digit code on a desk screen that "changes every thirty seconds". A photo of the wall QR then has no value.
4. Pattern flags. Two members checked in from one phone within minutes goes on the owner's list.
5. Location check, optional and off at first. A 2026 paper reports accuracy limits for location checks in this use ([SAI journal](https://thesai.org/Downloads/Volume17No10/Paper_2-A_Session_Bound_Attendance_Protocol_with_Rotating_QR_Codes.pdf), snippet only).

A member can still hand over an unlocked phone. Step 1 is the only one that catches that.

### How the money side really works

| Practice | What gyms do | Evidence |
|---|---|---|
| Balance payment | Part now, rest later, chased by hand. One vendor reminds at 3, 7 and 14 days | [CoachFit fees](https://www.coachfit.in/features/fees-and-payments) (vendor) |
| Offer months | "3+2", "6+2" and "12+2", where a member pays for 12 months and gets 2 free | [Burn Gym Panchkula](https://business.google.com/v/burn-gym-sector-8-panchkula/07181230276217946963/f8c4/_/lp/1235032823447439166/) |
| Admission fee | Charged once at joining on some plans, often waived to close the sale | [CoachFit members](https://www.coachfit.in/features/member-management) (vendor); an owner asks for the payment mode on it ([review](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=4fa3c806-2d0b-4d4e-b188-507bab3773f8)) |
| Freeze, chain | 5 days on 3 months, 15 on 6, 30 on 12, 60 on 24 | [cult.fit](https://cure.fit/cult?gmb=79) |
| Freeze, franchise | Medical only, 30 to 60 days, twice at most, ₹1,000 fee | [Anytime Fitness India](https://www.anytimefitness.com/en-in/membership-terms) (snippet only) |
| Freeze, sample contract | 2 months free on yearly, 15 days on quarterly, end date moves by the same days | [iPleaders](https://blog.ipleaders.in/drafting-gym-membership-agreement/) |
| Transfer | Some allow it if told within 10 days; others print "non-refundable and non-transferable" | [iPleaders](https://blog.ipleaders.in/drafting-gym-membership-agreement/), [Aulter Fitness](https://aulter-fitness.pages.dev/terms) |
| Upgrade | New plan "with the unused days taken off its price" | [CoachFit members](https://www.coachfit.in/features/member-management) (vendor) |
| Personal training | Packs of sessions. A session is ₹600 to ₹1,200 in Lucknow, Indore and Kochi. Trainers get 60% to 70% | [AskFitness](https://askfitness.pages.dev/blog/pt-marketplace-economics) (vendor) |
| Trainer share, other view | 40% to 60% in a Hyderabad job advert | Snippet only; the page refused us |

What our code does with each of these is in the [gap table in 08](08-build-spec.md#gap-table). In short: part payment and a simple freeze exist. Offers, discounts, admission fees, due dates, upgrades, transfers, extensions, cancellations, refunds and personal-training packs do not.

### Batches or classes

Dance and yoga studios sell a fixed slot, not a floating visit. Rijs sells Tuesday and Thursday batches. Delhi Dance Academy sells a weekend batch of 8 classes a month. Rival gym apps treat batches as basic: GymSathi includes "Unlimited members, plans & batches" in its ₹499 plan ([GymSathi pricing](https://gymsathi.in/pricing)), and Gymzee groups members into morning, evening or custom batches ([Gymzee](https://play.google.com/store/apps/details?id=com.gymzee)).

Answer: the first release needs batches, a roll call and a class count on the plan. Booking a single class, with waitlists and cancellation rules, can wait. This is our judgement from price lists and rival features, not from interviews (estimate). Test it with five studio owners.

## Competitors

Prices were re-read on the vendor's own page or its Google Play listing. Setup time is given only where the vendor states one.

| Tool | What it does | Price now | Trial and setup | What is missing or weak |
|---|---|---|---|---|
| [CoachFit](https://www.coachfit.in/pricing) | Members, dues, biometric, rotating code, classes, PT, member app, GST | ₹299 a month or ₹2,999 a year, unlimited members and staff; extra branch ₹199; WhatsApp ₹0.28 a reminder | 5-day trial, 5 members, no import until you pay; "Set up in an afternoon" | Young: 100+ installs, 7 reviews on [Play](https://play.google.com/store/apps/details?id=in.coachfit.app) |
| [GymSathi](https://gymsathi.in/pricing) | Dues, QR, one-tap WhatsApp, batches, import | ₹499, ₹999 or ₹1,999 a month; ₹2,999, ₹5,999 or ₹11,999 a year | 14-day trial, all features, free import help | Leads, GST invoices and the collector summary start at ₹999; biometric costs extra; 100+ installs |
| [MyGymDesk](https://mygymdesk.com/pricing) | Freeze, offers, PT commission, one biometric device, class booking | ₹699, ₹1,499 or ₹2,499 a month plus GST; Enterprise ₹39,999 a year | 7-day trial | Class booking and CRM start at the ₹1,499 plan; 3 staff on the first plan |
| [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager) | Members, fees, batches, Excel export | A reviewer reports ₹1,800 a year rising to ₹2,700 plus GST | Not stated | 50K+ installs, 4.6 stars; reviews complain about support and the price rise |
| [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym) | Members, invoices, PT | Not listed; reviewers mention ₹350 a month | Not stated | 1 lakh+ installs, 4.5 stars; login codes and PT session counts are complaints |
| [GymDesk, R S Labs](https://play.google.com/store/apps/details?id=com.rslabs.gymdesk) | Dues across plans, numbered receipts, registration form | First 6 months free | Not stated | Later price not shown |
| [GymXBook](https://play.google.com/store/apps/details?id=com.gymxbook.app) | QR attendance, plans, web login | From ₹599 a month | 7-day trial | Release note: "Fixed: half-yearly plans were given a 12-month expiry" |
| [GymCRM](https://play.google.com/store/apps/details?id=com.gymcrm.gym_crm) | Offline use, CSV import, printed QR | No price found | "Setting up takes under ten minutes." (vendor) | 1K+ installs, 25 reviews |
| [Okfit](https://okfit.in/blog/okfit-vs-gymforce-facts) | Member app QR, waitlists, eSSL link | ₹500, ₹1,000, ₹2,000 or ₹3,000 a month | 7-day trial | Its own pages disagree about eSSL sync |
| [Traqade](https://www.techjockey.com/detail/traqade-gym-management-software) | Full gym suite | "Price Available on Request" | Free data migration, says a reviewer | No public price |

Smaller tools we looked at: [MyGym](https://play.google.com/store/apps/details?id=in.studycafe.gymbook), [Gymzee](https://play.google.com/store/apps/details?id=com.gymzee), [DGymbook](https://play.google.com/store/apps/details?id=com.dgymbook.app) and [FitGymSoftware](https://play.google.com/store/apps/details?id=com.fitgymsoftware). None shows a price. DGymbook's Play data-safety section says data is not encrypted and cannot be deleted.

One ranking puts CoachFit first ([SalaryBox](https://salarybox.in/16-best-gym-management-software-in-india-2026-rankings/)). It reads like promotion, so we gave it no weight.

What this means for our price: a 300-member gym would pay us ₹1,999 a month, against ₹299 at CoachFit, ₹999 at GymSathi Growth or ₹1,499 at MyGymDesk Growth. We need either a lower entry price or a result those tools do not show. The pricing decision belongs to the shared foundation; the evidence is here.

## What owners say

Play Store quotes are copied exactly, with spelling as written. Each link opens that review.

### Support and price

1. "they increased from rs. 1800/-(Including GST) TO to 2700+ 18% GST per annum" (Vijit Bajpai, 1 star, December 2025, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=c072b042-b89b-46e0-b665-2989c517e247))
2. "No response by support team. Operating this app is also very hard and complicated." (Debadeep Das, 1 star, December 2026, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=21b2134b-7f71-4ef0-9cf1-cf4b530f9db0))
3. "not respond customer care app is ok customer care worst" (IRON BEAST Gym, 3 stars, February 2026, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=82992c23-9c4f-4dce-8876-43513ed0ef14))
4. "first subscription is 100 and next month they charge 350" (Dubi Chubu, 1 star, July 2024, [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=351082ac-bc90-4125-a2cf-5d173466c724))
5. "they will straight up say your hardware is at fault no matter how many device you use" (amarinder mathoda, 2 stars, May 2025, [FitGymSoftware](https://play.google.com/store/apps/details?id=com.fitgymsoftware&reviewId=3dc265c1-7009-44e6-80b9-e5ae6b033681))

### Lost data and login

6. "all my entries deleted automatically by app,now am facing trouble to rejoin all client" (A Google user, 1 star, July 2019, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=ce0c5db7-cced-49ff-bdcd-c290789a77e3))
7. "in the latest update facing many glitches can't login, OTP not received." (naval raninga, 2 stars, November 2026, [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=e9800796-a7f3-48df-bf9c-0adee3a1f67d))
8. "entry karne k bad members hi delete ho jate h ak member ki 4-5 bar entry ho jati h" (Sandeep Kumar, 1 star, April 2024, [MyGym](https://play.google.com/store/apps/details?id=in.studycafe.gymbook&reviewId=4619ff57-9c45-4719-831a-7d8823dfaa55)). In English: members vanish after entry, and one member gets entered 4 or 5 times.
9. "If i delete any gym plan it automatically erased that plan from existing invoices." (JGS MUSCLE FACTORY, 2 stars, May 2022, [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=f05529e4-1cc5-4592-ad4f-366eadfcf66e))
10. "My only concern is about privacy of data." (Prateek, 3 stars, June 2021, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=97a1fc84-6c49-41f5-b782-5418f6c37fc7))

### Dues, receipts and collection

11. "unka alag me save hona chaiye jab tak payment na aaye" (Tosif Sheopur, 4 stars, March 2024, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=12b168c4-33f3-4059-a004-af948c2bf743)). In English: people who owe money should be listed separately until they pay.
12. "it would be really good if u could integrate UPI with it, where the member when pays can show up as a record instead of having to go and look on bank account" (Beast Gamerz, 4 stars, August 2026, [Gymzee](https://play.google.com/store/apps/details?id=com.gymzee&reviewId=280b71f6-f1eb-48a0-87c4-ac71ef531b9b))
13. "please incorporate cash or online in Admission fee section." (Anonto boruah, 4 stars, May 2025, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=4fa3c806-2d0b-4d4e-b188-507bab3773f8))
14. "They should add 1.month wise collection 2.extend MEMBERSHIP" (Hitesh Arya, 2 stars, March 2022, [MyGym](https://play.google.com/store/apps/details?id=in.studycafe.gymbook&reviewId=68927f36-1b0f-48c5-8799-c42007f80cfa))
15. "1 Reciept Generation, 2, member freez option, 3.attendance report with edit attendance option" (Gymnastic Boys, 3 stars, December 2020, [MyGym](https://play.google.com/store/apps/details?id=in.studycafe.gymbook&reviewId=831d9a26-9fe4-4b2c-9e25-475745161883))

### Attendance, sessions and import

16. "kya is software mai biometric gate lock features bhi connect kr skta hai" (TECH BISHT, 3 stars, September 2025, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=4546c41c-76a5-4ac6-b60c-74a5d0a96025)). In English: can this software also connect to a biometric gate lock?
17. "will give 5 star if add to give attendence option once in a day due to security" (karan vidya valley school, 3 stars, September 2020, [MyGym](https://play.google.com/store/apps/details?id=in.studycafe.gymbook&reviewId=4f5f33be-f48a-42a0-88b2-c4744929064d))
18. "we have to keep another book to record the number of sessions used or consumed" (Willis Shah, 2 stars, February 2023, [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=0d47741b-be24-4708-998d-f6d19d18898e))
19. "Loving the app, wish it could do a client upload, would definitely purchase it" (Adrian Ormsby, 4 stars, January 2023, [GymBook](https://play.google.com/store/apps/details?id=com.gymhelper.gymmanager&reviewId=2828842f-01f0-4b57-8eda-6538e01919b6))

### What they praise

20. "this app is a very useful feature where you can upload members with excel." (Pankaj Kumar, August 2026, [GymSathi](https://play.google.com/store/apps/details?id=gymsathi.in.app))
21. "It helps me to send reminders to my members for the pending payment" (Jageshwar Saw, December 2026, [GymSathi](https://play.google.com/store/apps/details?id=gymsathi.in.app))
22. "QR attendance is working super smooth" (Avdesh Kumar, 5 stars, August 2026, [GymXBook](https://play.google.com/store/apps/details?id=com.gymxbook.app&reviewId=556b4932-0127-4c10-853e-d05a33c8def4))
23. "I have been using it for the last 4 years. It has made my work much easier and more professional." (Ajay Vairal, 5 stars, November 2026, [GoGym4U](https://play.google.com/store/apps/details?id=com.threeclick.gogym&reviewId=382bf0aa-3ede-4969-a308-19ddd69bf5c7))
24. "Free data migration - this was really helpful" (Deb, [Traqade on Techjockey](https://www.techjockey.com/reviews/traqade-gym-management-software))

Limits: angry users write more reviews than happy ones. Some praise on young apps may come from friends of the maker. We cannot prove that each reviewer owns a gym.

## Rules and tax

This is a product reading of the rules, not tax or legal advice. A chartered accountant should sign off the invoice format before launch.

### GST rate

- **Rate and condition.** [Notification 15/2025-Central Tax (Rate)](https://accounts.iith.ac.in/pdf/GST/15-2025-CTR-eng1758171762.pdf), 17 September 2025, in force from 22 September 2025, covers "Beauty and physical well-being services falling under Group 99972". Central tax is 2.5%, so 5% with state tax. The condition reads: "Provided that credit of input tax charged on goods and services used in supplying the service has not been taken". The link is a university's copy of the gazette text.
- **It covers gyms and yoga.** The GST Council says these services, "including services of health clubs, salons, barbers, fitness centers, yoga, etc. will attract GST rate of 5% without ITC. These services attracted 18% GST earlier." ([GST Council FAQ, question 72](https://gstcouncil.gov.in/sites/default/files/2025-09/faq.pdf)). The government's fact sheet repeats it ([PIB](https://pib.gov.in/FactsheetDetails.aspx?Id=149285)).
- **No choice of 18%.** The tax board, as quoted in the press: “The 5% without ITC rate on beauty and physical well-being services is mandatory. Service providers do not have the option to charge 18% with ITC on these services” ([Business Today](https://www.businesstoday.in/india/story/gst-rate-cut-salon-visits-gyms-yoga-classes-to-get-cheaper-from-sept-22-says-cbic-494193-2025-09-16)).
- **What it means for an owner.** GST paid on rent, machines and our own software fee cannot be claimed back against membership income. Our 18% is a real cost to them, so quote prices with GST included.
- **Dance and martial arts are not settled.** Coaching may fall under a different heading at 18% ([Busy](https://busy.in/sac-code-9992.md), snippet only). We found nothing official on martial arts. Keep GST set per plan and tell studios to ask their accountant.
- **Service code.** GymSathi's sample receipt uses 999723 ([templates](https://gymsathi.in/templates)). Busy lists 999722 for gyms ([Busy](https://busy.in/gst-rates/gym/), snippet only). They disagree, so the code must be editable.

### Who must register, and what paper to give

- The threshold for services is ₹20 lakh turnover a year, or ₹10 lakh in special-category states. "Below that a single-floor neighbourhood gym stays outside GST entirely." ([OkCredit](https://okcredit.in/blog/how-to-start-gym-business/)). Lists of special states differ between sites ([Taxmann](https://www.taxmann.com/post/blog/gst-registration-limit), snippet only).
- At ₹1,000 a month, ₹20 lakh a year is about 167 paying members (our arithmetic). So our smallest customers will often be unregistered, and most 300-member gyms should be registered.
- An unregistered gym gives a plain receipt with no GST line. A registered gym gives a tax invoice. It needs the GSTIN, a serial number "unique for a financial year", the service code, the value after discount, the tax rate, the central and state tax amounts, and a signature. An advance needs a receipt voucher ([CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html)). That page may show an early version of the rules, so an accountant must check the current text.

### Refunds

- "No refund" clauses do not always hold. A consumer rights site reports that the Delhi State Commission upheld a ₹20,000 refund on a ₹24,000 gym fee for the unused part (FA 70/2024, 9 April 2026; the gym had not contested it), and that the National Commission held a holiday club's no-refund clause unfair (RP 259 of 2022, 30 October 2026). In that case the member had used nothing, and the Commission said a refund could be reduced for the months that had passed and a reasonable charge ([Right to Information Wiki](https://righttoinformation.wiki/gym-membership-cancellation-refund-india)). We did not read the orders themselves.
- Product meaning: staff need a refund and cancel flow with a fair pro-rata figure, not only a "no refunds" line.

### Member data

| Rule | What it says | What RepVault must do |
|---|---|---|
| [DPDP Act 2023](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf), section 5(2) | Where consent was given before the Act starts, the business must send a notice "as soon as it is reasonably practicable" | Imported members get a notice with the first message |
| Same, section 9(1) | A child's data needs "verifiable consent of the parent" | Guardian name, phone and consent for under-18s in dance and martial-arts batches |
| Same, section 9(3) | No "tracking or behavioural monitoring of children or targeted advertising directed at children" | Keep under-18s out of at-risk scoring and offers until a lawyer confirms an exemption |
| DPDP Rules 2025 | "an eighteen-month period for phased compliance" from November 2025 ([PIB](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)) | Main duties start 13 May 2027. Build now |
| Older rules of 2011 | List "biometric information" as sensitive data, and stay in force until 13 May 2027 ([Taxmann](https://www.taxmann.com/post/blog/spdi-rules-vs-dpdp-act)) | Another reason to store no biometric data |

Two other legal notes read the 2025 notification as ending the 2011 rules at once (seen in search results only). Storing no biometric data makes the point moot for us.

## The first hour

### What a new owner must do

1. Name the gym, enter the UPI ID and say whether it is GST registered.
2. Set 3 to 6 plans with the price members actually pay.
3. Bring in the member list.
4. Fix the rows that failed.
5. Print the QR, or open the desk screen.
6. Take one real payment and see the receipt.
7. Send one real reminder.
8. Add the desk person and trainers.

### Why owners drop out

- Typing the register in by hand. CoachFit says this "is the reason most gyms give up on day one" ([CoachFit members](https://www.coachfit.in/features/member-management), vendor, no data given).
- One bad row rejects the whole file. The same page answers it: "Every row is independent. One bad phone number does not throw away the file".
- Exact column names. GymMaster needs its own header names ([GymMaster help](https://help.gymmaster.com/311633-Mass-Prospect-Data-Upload-Tool)). Gymflow warns that a "+" at the start of a phone number gets dropped ([Gymflow](https://support.gymflow.io/articles/2197836-user-import-guide), snippet only).
- Trial limits. CoachFit's trial stops at 5 members with no import, so an owner cannot see their own gym in it. A trial with full import is an opening for us.
- Nobody answers. See quotes 2, 3 and 5.
- A fresh import that floods the screen. In our product, every imported member would show as "at risk" on day one, because they have no check-ins yet.

### What import files contain

| Column | GymSathi template | Purshology Excel | CoachFit import |
|---|---|---|---|
| Name | Member Name | Name | Name |
| Phone | Phone Number | Mobile Number | Number |
| Member code | Member Code (attendance sheet) | Member ID | |
| Gender | Gender | | |
| Plan | Plan Name | Membership Plan | Plan |
| Joined or start | Start Date | Join Date | Joined date |
| End | Expiry Date | End Date | End date, optional |
| Fee | Plan Fee (INR) | Amount Due | |
| Paid | Paid Amount (INR) | Amount Paid | |
| Balance | Pending Due (INR) | Balance | Fees owed |
| Mode | Payment Mode | | |
| Status | Status (attendance sheet) | Status | |
| Notes | Notes, for example "Morning 7 AM batch" | | |

Sources: [GymSathi template file](https://gymsathi.in/assets/downloads/gym-member-list-template.csv), [Purshology free template](https://www.purshology.com/2026/07/gym-fitness-center-admin-free-excel-template-for-tracking-memberships/), [CoachFit members](https://www.coachfit.in/features/member-management). GymSathi dates are YYYY-MM-DD. Attendance registers add one column per day, 01 to 31, marked P or A.

Four lessons. The batch can hide in the notes column. "Amount Due" means the fee in one file and could mean the balance in another. Families share a number, and CoachFit lets several members sit on one phone. The smallest useful row is name, phone, plan, end date and balance. We could not open a real gym's own Excel file, so test the importer with three real files before launch. The import format we chose is in [08, feature 2](08-build-spec.md#2-gym-setup-and-member-import).

## Where we can win

QR check-in alone is not a win. CoachFit, GymSathi, GymXBook and GymCRM all have it. These three are open ground, going by the rival pages and listings we read.

1. **Money the owner can trust.** One dues figure per person across every old plan, a daily cash count against what the app expected, and a "member says paid, staff confirm" step for UPI. GymSathi shows a collector summary from its ₹999 plan. We found no rival page that describes a counted-cash close. Evidence: quotes 11, 12 and 14, and the ₹23 lakh case.
2. **Your whole gym in the trial, in under an hour.** Paste from Excel, fix bad rows on screen, undo the import, no false alarms afterwards. The cheapest rival blocks import in its trial. Evidence: quotes 19, 20 and 24.
3. **Personal-training sessions both sides agree on.** The member confirms each session on their phone, and the pack balance is visible to all three people. We found no rival page that describes a member confirming a session. Evidence: quote 18.

A fourth point is about conduct, not code. Owners punish surprise price rises and silent support. A published renewal price and a named WhatsApp support number would answer quotes 1 to 5. Do not promise a reply time we cannot staff.

"We did not find it" is not proof that nobody has it. We read public pages, not the products.

## What changed since docs/04

| Old statement | Where | Now |
|---|---|---|
| MyGymDesk costs ₹809 to ₹829 a month | docs/04, docs/03, docs/05, README | ₹699, ₹1,499 or ₹2,499 a month plus GST on [its own page](https://mygymdesk.com/pricing) |
| "Cheap Indian tools record members", growth features cost more | docs/04 positioning, README, docs/06 | No longer true. Tools at ₹299 to ₹999 list leads, WhatsApp, QR, PT and batches with unlimited members |
| Traqade costs ₹12,000 to ₹18,000 a year | docs/04 | Its [listing](https://www.techjockey.com/detail/traqade-gym-management-software) now says "Price Available on Request" |
| GST at 5% "per several tax sites", some say 18% | docs/04, AGENTS.md question 6 | Confirmed by the notification and the GST Council. It is mandatory for registered gyms. Unregistered gyms charge none |
| "No biometric hardware to buy" as a selling point | README, docs/02 | Weak. Many gyms own a reader already. Say "works beside your machine, stores no fingerprints" |
| Fingerprint machines are replaced by QR | docs/02 | Only for attendance at a staffed desk. Not for a locked door |
| PT "session sign-off by member" | docs/01, docs/02; README says "session sign-off" is built | Only staff mark sessions done. The member confirms nothing |
| GST invoice is sent automatically | docs/01, docs/02 | The code makes a number and a text message. There is no invoice page, tax split or service code |
| Class booking and batches are both "(estimate)" trends | docs/04 | Batches are standard in cheap tools and are needed now. Class booking can wait |
| CoachFit, GymSathi, GymBook and GoGym4U | Missing from docs/04 | These are the tools an independent owner will compare us with |

## Sources not reachable

| Source | What happened |
|---|---|
| Capterra, G2, Trustpilot | Refused automated reading (403). Older prices from them in docs/04 are not re-checked |
| Anytime Fitness India terms | The page came back empty. Freeze rules are from a search result |
| Current text of CGST rule 46, and the GST Council invoice flyer | No connection. We read an older CBIC rules page instead |
| Hyderabad trainer job advert | Refused (403) |
| Fitnexa, Gymzee website, Tara Fitness terms | No connection, or the site now sells the domain |
| Okfit pricing and help pages | Page not found. Prices are from its blog |
| GymXBook and DGymbook pricing pages | No price in the page |
| A gym owner's essay about an ₹18,000 yearly fee | The link now opens the blog host's own sales page |
| Reddit and Quora owner threads | None found that we could open. YouTube was not tried |
| A real gym's Excel file | Not public. Templates were used instead |
