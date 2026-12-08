-- Run only with the pending migration in the same rollback transaction.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aa910000-0000-4000-8000-000000000001',true);
INSERT INTO public.household_invitations(household_id,invite_code,email,display_name,role,invited_by) VALUES ('aa910000-0000-4000-8000-000000000010','VITA-SYNTHETIC-ACCESSTEST','access-member@stravix-test.invalid','Synthetic member','member','aa910000-0000-4000-8000-000000000001');
DO $test$
DECLARE h uuid; target uuid; denied boolean;
BEGIN
h:=public.vita_bootstrap_user_household('Existing','Existing'); IF h <> 'aa910000-0000-4000-8000-000000000010'::uuid THEN RAISE EXCEPTION 'existing owner failed'; END IF;
PERFORM set_config('request.jwt.claim.sub','aa910000-0000-4000-8000-000000000003',true);
denied:=false; BEGIN PERFORM public.vita_bootstrap_user_household('Unauthorized','Unauthorized'); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'AUTH_FORBIDDEN:%' THEN denied:=true; ELSE RAISE; END IF; END; IF NOT denied THEN RAISE EXCEPTION 'public bootstrap allowed'; END IF;
denied:=false; BEGIN PERFORM public.vita_accept_household_invite('VITA-SYNTHETIC-ACCESSTEST',null); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'AUTH_FORBIDDEN:%' THEN denied:=true; ELSE RAISE; END IF; END; IF NOT denied THEN RAISE EXCEPTION 'wrong email allowed'; END IF;
PERFORM set_config('request.jwt.claim.sub','aa910000-0000-4000-8000-000000000002',true);
h:=public.vita_bootstrap_user_household('Invited','Invited'); IF h <> 'aa910000-0000-4000-8000-000000000010'::uuid THEN RAISE EXCEPTION 'invite acceptance failed'; END IF;
SELECT id INTO target FROM public.household_members WHERE user_id='aa910000-0000-4000-8000-000000000002' AND household_id=h;
denied:=false; BEGIN PERFORM public.vita_update_member_role(h,target,'partner','active'); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'AUTH_FORBIDDEN:%' THEN denied:=true; ELSE RAISE; END IF; END; IF NOT denied THEN RAISE EXCEPTION 'self escalation allowed'; END IF;
PERFORM set_config('request.jwt.claim.sub','aa910000-0000-4000-8000-000000000001',true);
PERFORM public.vita_update_member_role(h,target,'viewer','revoked');
PERFORM set_config('request.jwt.claim.sub','aa910000-0000-4000-8000-000000000002',true);
denied:=false; BEGIN PERFORM public.vita_bootstrap_user_household('Revoked','Revoked'); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'AUTH_FORBIDDEN:%' THEN denied:=true; ELSE RAISE; END IF; END; IF NOT denied THEN RAISE EXCEPTION 'revoked bootstrap allowed'; END IF;
END $test$;
RESET ROLE;
SELECT 'closed admission, email binding, escalation denial and revocation: PASS (rollback)' AS result;
ROLLBACK;