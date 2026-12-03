-- LOTUS seed: team, cars and the 2027 price list (valid from 1 January 2027).
-- Weekly days off: 0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday, 4 = Thursday.

insert into staff (full_name, display_name, role, weekly_day_off) values
  ('Ni Made', 'Ni Made', 'therapist', '{2}'),
  ('Siti', 'Siti', 'therapist', '{3}'),
  ('Ari', 'Ari', 'therapist', '{2}'),
  ('Wina', 'Wina', 'therapist', '{3}'),
  ('Yuli', 'Yuli', 'therapist', '{2}'),
  ('Ni Luh Putu Kertiningsih', 'Putu', 'therapist', '{4}'),
  ('Dewi', 'Dewi', 'therapist', '{1}'),
  ('Ni Putu Kartini', 'Tini', 'therapist', '{4}'),
  ('Abdelhameed', 'Abdelhameed', 'driver', '{3}'),
  ('Idris', 'Idris', 'driver', '{4}'),
  ('Osman', 'Osman', 'driver', '{2}'),
  ('Murteda', 'Murteda', 'driver', '{3}'),
  ('Bilal', 'Bilal', 'driver', '{}');

update staff set preferred_language = 'ar' where role = 'driver';

insert into vehicles (name, therapist_capacity, bed_capacity, default_driver_id) values
  ('Van 1', 4, 4, (select id from staff where display_name = 'Abdelhameed')),
  ('Van 2', 4, 4, (select id from staff where display_name = 'Idris')),
  ('CMC', 3, 3, (select id from staff where display_name = 'Osman')),
  ('Small car', 2, 2, (select id from staff where display_name = 'Murteda'));

-- Massages: one row per treatment and duration. Couple prices are worked out by rule
-- (both single prices minus AED 25), so they are not stored here.
insert into services (name, category, duration_min, price_aed)
select t.name, 'massage', d.mins, d.price
from (values
  ('Balinese Massage', 400, 525, 650),
  ('Foot Massage', 400, 525, 650),
  ('Reflexology', 400, 525, 650),
  ('Aromatherapy', 475, 600, 725),
  ('Warm Oil Massage', 475, 600, 725),
  ('Hot Stone Massage', 525, 650, 775),
  ('Cupping', 525, 650, 775),
  ('Deep Tissue Massage', 475, 600, 725),
  ('Sport Massage', 475, 600, 725),
  ('Muscle Relief Focus', 475, 600, 725),
  ('Lymphatic Drainage', 475, 600, 725),
  ('Madero Therapy', 475, 600, 725)
) as t(name, p60, p90, p120)
cross join lateral (values (60, t.p60), (90, t.p90), (120, t.p120)) as d(mins, price);

insert into services (name, category, duration_min, price_aed, min_notice_hours) values
  ('Harmony Transcendence', 'signature', 60, 999, 24),
  ('Harmony Transcendence', 'signature', 90, 1499, 24),
  ('Prenatal or Postnatal Massage', 'prenatal', 60, 425, 0),
  ('Prenatal or Postnatal Massage', 'prenatal', 90, 525, 0),
  ('Prenatal Massage + Head & Face', 'prenatal', 90, 575, 0),
  ('Prenatal Massage + Head & Face', 'prenatal', 120, 675, 0),
  ('Prenatal Massage + Body Scrub', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Body Scrub', 'prenatal', 120, 725, 0),
  ('Prenatal Massage + Facial', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Facial', 'prenatal', 120, 725, 0),
  ('Prenatal Massage + Gua Sha Hair Oil', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Gua Sha Hair Oil', 'prenatal', 120, 725, 0),
  ('Basic Facial', 'facial', 45, 450, 0),
  ('Oxygeno Facial', 'facial', 60, 600, 0),
  ('Deep Cleansing Facial', 'facial', 60, 600, 0),
  ('Lymphatic Facial', 'facial', 60, 600, 0),
  ('HydraFacial Mini', 'facial', 30, 450, 0),
  ('HydraFacial', 'facial', 60, 600, 0),
  ('Signature HydraFacial', 'facial', 90, 850, 0),
  ('Madero Therapy + Cavitation & RF', 'body contouring', 90, 685, 0),
  ('Madero Therapy + Cavitation & RF', 'body contouring', 120, 810, 0),
  ('Head, Foot or Facial Massage (add-on)', 'add-on', 30, 180, 0),
  ('Body Scrub (add-on)', 'add-on', 30, 200, 0),
  ('Facial Treatment (add-on)', 'add-on', 30, 250, 0),
  ('Gua Sha Hair Oil Treatment (add-on)', 'add-on', 30, 250, 0);
