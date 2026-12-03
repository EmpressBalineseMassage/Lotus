-- Office logins. Run this before 0003_logins_and_access.sql.
-- Each person logs in with an e-mail link sent to that address.
insert into staff (full_name, display_name, role, email) values
  ('Amna Ibrahim', 'Amna', 'owner', 'amnaibrahim@hotmail.com'),
  ('Mohamed Derko', 'Mohamed', 'owner', 'moderko03@gmail.com'),
  ('Kim Figueroa', 'Kim', 'va', 'rozenfigz@gmail.com');
