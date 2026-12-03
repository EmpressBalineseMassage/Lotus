# Switching LOTUS from sample data to real data

Run in the Supabase SQL editor, in this order. Each file is safe to run once.

1. `supabase/seed/0001_team_cars_services.sql` (team, cars, 2027 prices)
2. `supabase/seed/0002_office_staff.sql` with the three office emails filled in
3. Migrations `0003` to `0012` in number order
4. Supabase, Authentication, URL configuration: site URL and redirect URL set to the LOTUS web address
5. Vercel environment: `NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN=1`, remove `NEXT_PUBLIC_LOTUS_DEMO`, redeploy
6. Send the three login invitations (Supabase, Authentication, Users, Invite) or let each person use "email me a link" on /login
7. Fresha history: run `scripts/fresha_import.py` with the approved duplicate list, then the `import_*.sql` files in order

Online booking (/book) stays off until `online_booking_settings.enabled` is set to true at go-live.
