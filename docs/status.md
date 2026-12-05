# LOTUS: what is built

LOTUS runs in shadow next to Fresha. Nobody depends on it until every phase is done and tested.
Login switched on 3 Dec 2026 for Amna, Mohamed and Kim; the database holds the team, cars and prices.

## Built

| Part | Where | What it does |
|---|---|---|
| Calendar | /calendar | Day, 3 days, week, month; therapists in columns; working-only, all or one therapist; small/medium/large; hover card (client, phone, value, tags, treatment, address, new client); statuses in colours; set-up and leave time; 12-hour rest blocked automatically; click a slot for new, group or block; value strip for owners and VA |
| Bookings | calendar dialog | Single and group, client search or new client, address or new address, outside Dubai, labels, warnings for day off, rest, blocks and overlaps |
| Clients | /clients | Search by name, phone or email; details, one consent tick, do-not-upsell, due date with current pregnancy week, up to 3 phones with kind, several addresses with pin and access notes, household, packages, booking history and spend |
| Checkout | /checkout | Couple prices, discount on treatments only, evening surcharge and late-start fee never discounted, tips, split payments, payment before the visit (booking becomes Confirmed), part payment only with an owner, package sessions and gift cards, tax invoice, reopen with a credit note |
| Invoices | /invoice | Tax invoice and tax credit note, print or save as PDF |
| Packages | /packages | Catalogue (owners), selling, pause and restart, change end date, auto-renew and a To renew list, swap to a treatment of equal or lower value, household use at the same address, monthly memberships |
| Gift cards | /packages | Sell with an 8-character code, balance check at checkout, open balance |
| Drivers | /rides | Drop-off and pick-up per booking with driver, time and car, each driver's run with warnings, Uber costs |
| Phone screens | /driver, /me | Driver (Arabic or English) with Maps, Waze and Dropped off / Picked up; therapist with bookings, notes, pregnancy week, rides and Treatment finished |
| Reports | /reports | Sales and payments by method, VAT by month, gift card and package balances, payroll, therapists, client lists (birthdays, postnatal, lapsed), lifetime value by source, Xero CSV |
| Settings | /settings | Team, logins, days off, pay (owners and VA only), cars, prices, areas and rush hours, TRN and invoice details, public holidays, change history and full download (owners) |
| Booking changes | calendar details | Confirm, move, cancel, no-show; 3-hour rule with owner exception; warnings for short notice, rush hour, unknown area, notice per treatment |
| Online booking | /book | Clients choose treatment, area and day; free times by morning, afternoon and evening; request saved for the office. Off until go-live |
| Requests | /requests | Wish list for LOTUS |
| Fresha import | scripts/fresha_import.py | Clients, phones, addresses, 16,829 appointment lines, open gift cards and packages; duplicate list for approval |

## Waiting on Amna

- Login emails for Amna, Mohamed and Kim, and OK to set the login address and send invitations
- Duplicate client list back (Keep / Merge)
- Commission %, salaries and public holiday extra per team member (Settings, Team)
- TRN and invoice details (Settings, Business)

## Still to build

- Area list check (Settings, Areas and rush hour)
- Client login to see sessions left (never total spend)
- Tax invoice by email at checkout, payment links and automatic payment matching (Wio questions pending)
- Packages, memberships and gift card balances from Fresha at switch-over
- Phase 2: Kyra on WhatsApp, messages, marketing, reviews
- Phase 3: products and stock reminders

## Go-live checklist (switch from Fresha to LOTUS)

- Settings, Business: fill in the bank fee % per payment method (Amna asked to be reminded)
- Settings, Business: reminders mode from Off to On (template lotus_reminder_3h is approved)
- Settings, Business: team messages to "Phone notifications only (free)"; every therapist and driver taps "Turn on notifications" on her LOTUS phone page (iPhone: add LOTUS to the home screen first)
- Settings, Team: WhatsApp number for every therapist and driver (only needed for the WhatsApp backup)
- Online tips use the Ziina key saved on the website (Settings > Gift vouchers); keep the website in live mode
- Google review link is set; TripAdvisor does not list mobile massage services, so no TripAdvisor link
- Online booking on
