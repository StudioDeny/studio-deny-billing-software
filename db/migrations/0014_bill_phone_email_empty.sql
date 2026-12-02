-- db/migrations/0014_bill_phone_email_empty.sql
-- Shop bills have never printed the shop's phone and email. 0011 copied them
-- into the bill details, which would have added two new lines to every
-- reprint. They start empty instead, so a bill reprinted today looks exactly
-- as it did; the owner can fill them in Settings -> Business profile to
-- print them from then on.
begin;

update public.pos_settings
set bill_details = bill_details || jsonb_build_object('phone', '', 'email', '')
where bill_details ? 'phone' or bill_details ? 'email';

commit;
