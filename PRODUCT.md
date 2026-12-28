# PRODUCT.md: RepVault

Durable product context for design work (impeccable `init`). Product truth lives in README.md and docs/; this file keeps what a designer needs.

## What it is

QR-first member engine for independent Indian gyms and studios: entrance QR check-in, walk-in trial leads with DPDP consent, WhatsApp renewal and dues reminders with UPI links, rule-based churn alerts, PT booking. India first, INR.

## Who uses which surface, and where

| Surface | User | Scene | Mode |
|---|---|---|---|
| `/` landing | Gym owner deciding whether to try it | Phone, often on WhatsApp's in-app browser; laptop at home | Persuade |
| `/demo` | Prospect trying the product | Phone or laptop, one or two taps to a working screen | Operate |
| `/c`, `/t` QR pages | Member or walk-in at the gym door | Phone, standing, one hand, bright gym lighting, 10 seconds | Operate |
| `/m` member page | Member from a WhatsApp link | Phone, at home or in the gym | Operate |
| `/desk` | Front-desk staff | Tablet or laptop at the counter, all day, lit room | Operate |
| `/owner`, `/pt`, settings | Owner (often also head trainer), trainers | Phone at 7 am, laptop in the evening | Operate |

## What success looks like

- A prospect lands on a working screen in one or two taps and sees their own gym's problem solved (who is about to quit).
- A member checks in within one tap on a linked phone (linked by opening their own page).
- The owner knows the three jobs of the day (renew, rescue, call) without reading charts.

## Constraints

- Astryx design system only (components, tokens, theme). No raw div/span layout, no hex or px in components, no Tailwind.
- Demo data is fictional; WhatsApp and UPI are simulated and must say so.
- Consent: two separate opt-ins, default off. Never pre-tick.
- Copy: plain Indian English, the gym's own words (plan, dues, renew, walk-in, PT, desk).
