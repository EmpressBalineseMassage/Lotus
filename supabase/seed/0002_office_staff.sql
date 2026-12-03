-- Office logins. Fill in the three emails, then run this before 0003_logins_and_access.sql.
-- Each person logs in with an email link sent to that address.
insert into staff (full_name, display_name, role, email) values
  ('Amna Ibrahim', 'Amna', 'owner', '[AMNA EMAIL]'),
  ('Mohamed Derko', 'Mohamed', 'owner', '[MOHAMED EMAIL]'),
  ('Kim', 'Kim', 'va', '[KIM EMAIL]');
