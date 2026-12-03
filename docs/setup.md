# Switching LOTUS from sample data to real data

Run in the Supabase SQL editor, in this order. Each file is safe to run once.

1. `supabase/seed/0001_team_cars_services.sql` (team, cars, 2027 prices)
2. Migration `0003_logins_and_access.sql`
3. `supabase/seed/0002_office_staff.sql` (the three office logins)
4. Migrations `0004` onwards in number order
5. Supabase, Authentication, URL configuration: site URL and redirect URL set to the LOTUS web address
6. Vercel environment: `NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN=1`, remove `NEXT_PUBLIC_LOTUS_DEMO`, redeploy
7. Send the three login invitations (Supabase, Authentication, Users, Invite) or let each person use "email me a link" on /login
8. Fresha history: run `scripts/fresha_import.py` with the approved duplicate list, then the `import_*.sql` files in order

Online booking (/book) stays off until `online_booking_settings.enabled` is set to true at go-live.

Invoice e-mails need `BREVO_API_KEY` in Vercel and the sender address (invoice@...) verified in Brevo.
