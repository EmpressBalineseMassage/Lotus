# LOTUS phase 1

Phase 1 runs in shadow next to Fresha. Nobody depends on it until every phase is done and tested.

## Scope

1. Back-office calendar: therapists in columns, day and week view, statuses and labels with colours.
2. Clients: several addresses (pin + label) and up to 3 labelled phone numbers per client, household links, regular therapist, pregnancy due date (current week calculated), do-not-upsell flag, consent.
3. Bookings: single, couple and group, set-up and leave buffers (10 to 15 min each side), travel time from the route, outside-Dubai label, gift card or package reserved as payment at booking.
4. Driver phone web app (English and Arabic): today's stops, Google Maps and Waze buttons, drop-off tap sets Arrived, running-late button, ride counts per driver, no prices or client phone numbers.
5. Therapist phone web app: today's bookings, Finished button, own tips. No commission.
6. Staff logins and roles: owner, ops coordinator, VA, therapist, driver.
7. Fresha import: clients, appointments, packages (old memberships too), gift cards, merged duplicates after approval.
8. Activity log on every record, daily backups, full data export.

## Stack

- Database and logins: Supabase (organisation Derko Empire FZC)
- App: Next.js, hosted on Vercel
- Maps: Google Maps Platform (key created by Amna)
- Phone apps: installable web apps, no app store

## Not in phase 1

Payments, checkout, invoices, commission, payroll, reports, messages, Kyra, client self-booking, marketing. See the LOTUS feature list.
