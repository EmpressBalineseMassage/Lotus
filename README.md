# LOTUS

Booking and operations platform for Empress Balinese Massage (Derko Empire FZC).

## What's here

- `app/calendar`: back-office calendar, therapists in columns, statuses, labels, set-up and leaving time, booking panel
- `app/login`: staff login by email link
- `supabase/migrations`: database tables (already applied to the Supabase project "Lotus for Empress", Mumbai)
- `supabase/seed`: team, cars and the 2027 price list
- `docs/phase-1.md`: phase 1 scope

## Running it

Without the two Supabase values the app shows sample data, so screens can be reviewed safely.

1. Copy `.env.example` to `.env.local` and fill in the two Supabase values.
2. `npm install`, then `npm run dev`, and open http://localhost:3000.
