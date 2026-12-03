# Moving the Fresha history into LOTUS

1. Export from Fresha: client list (export), client list report, appointment list. Keep them out of this repo.
2. Run `python3 -I scripts/fresha_import.py <exports folder> <private output folder>`.
   It writes `duplicates_to_check.xlsx`, numbered `import_*.sql` files and `summary.txt`.
3. Amna checks `duplicates_to_check.xlsx` (Keep / Merge columns) and sends it back.
4. Run the script again with that file as the third argument, so the merges are applied.
5. Apply migration `0004_fresha_history.sql`, then run the `import_*.sql` files in order in the Supabase SQL editor.

What comes across: every client card (phones, email, birthday, marketing consent, staff alert, tags, loyalty points),
every appointment line with its therapist, service name, price after discount and status. Lines for the same client at
the same time become one booking, so couples show as one booking with two therapists. Surcharges are kept as fee lines
and are not drawn on the calendar. Former therapists are added as inactive team members.

Open gift cards (import_06) and active or paused packages (import_07) are imported too. Run them again at switch-over
from a fresh export so balances are current: gift card balances update in place. Package sessions reserved in Fresha count
as unused, because they are used at checkout in LOTUS. Old one-off memberships in Fresha are all expired or used, so they
stay in Fresha's history only.
At switch-over the imported Fresha bookings (source = 'fresha') are cleared and loaded again from a fresh export.
Client IDs come from Fresha IDs, so they stay the same between runs.
