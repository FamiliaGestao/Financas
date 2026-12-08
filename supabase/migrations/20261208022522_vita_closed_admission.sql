-- Closed admission. Existing active users retain access. No financial records modified.
BEGIN;
REVOKE INSERT, UPDATE, DELETE ON public.household_members FROM authenticated;
REVOKE INSERT ON public.households FROM authenticated;
REVOKE UPDATE ON public.household_invitations FROM authenticated;
GRANT UPDATE(status) ON public.household_invitations TO authenticated;
DROP POLICY household_invitations_insert ON public.household_invitations;
CREATE POLICY household_invitations_insert ON public.household_invitations FOR INSERT TO authenticated WITH CHECK (vita_private.can_manage_household(household_id) AND invited_by=(SELECT auth.uid()) AND email IS NOT NULL AND length(trim(email))>3 AND status='pending' AND accepted_by IS NULL AND accepted_at IS NULL);
DROP POLICY household_invitations_update ON public.household_invitations;
CREATE POLICY household_invitations_update ON public.household_invitations FOR UPDATE TO authenticated USING (vita_private.can_manage_household(household_id) AND status='pending') WITH CHECK(vita_private.can_manage_household(household_id) AND status='revoked');
CREATE OR REPLACE FUNCTION public.vita_accept_household_invite(
  p_invite_code text,
  p_display_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_inv public.household_invitations%ROWTYPE;
  v_final_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED: authenticated user is required';
  END IF;

  SELECT * INTO v_inv
  FROM public.household_invitations
  WHERE invite_code = trim(p_invite_code)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND: convite inexistente';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITE_INVALID_STATUS: convite já utilizado ou revogado';
  END IF;

  IF v_inv.expires_at <= now() THEN
    UPDATE public.household_invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'INVITE_EXPIRED: convite expirado';
  END IF;

  IF v_inv.email IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=v_uid AND u.email_confirmed_at IS NOT NULL AND lower(u.email)=lower(v_inv.email)) THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: convite exige o e-mail confirmado autorizado';
  END IF;
  IF EXISTS (SELECT 1 FROM public.household_members m WHERE m.household_id=v_inv.household_id AND m.user_id=v_uid) THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: vínculo existente deve ser gerenciado pelo administrador';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.household_members m WHERE m.household_id=v_inv.household_id AND m.user_id=v_inv.invited_by AND m.status='active' AND m.role IN ('owner','partner')) THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: convite sem administrador ativo';
  END IF;

  v_final_name := COALESCE(NULLIF(trim(p_display_name), ''), v_inv.display_name);

  INSERT INTO public.profiles (id, full_name, ai_consent_enabled)
  VALUES (v_uid, v_final_name, false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.household_members (
    household_id, user_id, display_name, role, status, invited_by
  )
  VALUES (
    v_inv.household_id, v_uid, v_final_name, v_inv.role, 'active', v_inv.invited_by
  )
  ;

  UPDATE public.household_invitations
  SET status = 'accepted', accepted_by = v_uid, accepted_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_inv.household_id,
    v_uid,
    'household.invite_accepted',
    'household_invitation',
    v_inv.id,
    jsonb_build_object('role', v_inv.role)
  );

  RETURN v_inv.household_id;
END;
$$;

REVOKE ALL ON FUNCTION public.vita_accept_household_invite(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_accept_household_invite(text, text) TO authenticated;


CREATE OR REPLACE FUNCTION public.vita_bootstrap_user_household(p_display_name text DEFAULT 'Titular', p_household_name text DEFAULT 'Minha Família')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_uid uuid := (SELECT auth.uid()); v_household_id uuid; v_invite_code text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT m.household_id INTO v_household_id FROM public.household_members m WHERE m.user_id=v_uid AND m.status='active' ORDER BY m.created_at LIMIT 1;
  IF v_household_id IS NOT NULL THEN RETURN v_household_id; END IF;
  SELECT i.invite_code INTO v_invite_code FROM public.household_invitations i JOIN auth.users u ON u.id=v_uid AND u.email_confirmed_at IS NOT NULL AND lower(u.email)=lower(i.email)
  WHERE i.status='pending' AND i.expires_at>now() AND NOT EXISTS(SELECT 1 FROM public.household_members m WHERE m.user_id=v_uid AND m.household_id=i.household_id) AND EXISTS(SELECT 1 FROM public.household_members m WHERE m.household_id=i.household_id AND m.user_id=i.invited_by AND m.role IN ('owner','partner') AND m.status='active')
  ORDER BY i.created_at LIMIT 1;
  IF v_invite_code IS NULL THEN RAISE EXCEPTION 'AUTH_FORBIDDEN: solicite um convite válido ao administrador'; END IF;
  RETURN public.vita_accept_household_invite(v_invite_code,p_display_name);
END;
$$;
REVOKE ALL ON FUNCTION public.vita_bootstrap_user_household(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vita_bootstrap_user_household(text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.vita_update_member_role(
  p_household_id uuid,
  p_member_id uuid,
  p_role text,
  p_status text DEFAULT 'active'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.household_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT vita_private.can_manage_household(p_household_id) THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: somente owner ou partner pode gerenciar integrantes';
  END IF;

  IF p_role NOT IN ('partner', 'member', 'viewer') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: papel inválido para alteração';
  END IF;

  IF p_status NOT IN ('active', 'revoked') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: status inválido';
  END IF;

  SELECT * INTO v_target
  FROM public.household_members
  WHERE id = p_member_id AND household_id = p_household_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND';
  END IF;

  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: não é permitido rebaixar ou revogar o titular';
  END IF;

  IF v_target.user_id = v_uid THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: não é permitido alterar o próprio vínculo';
  END IF;

  UPDATE public.household_members
  SET role = p_role,
      status = p_status,
      updated_at = now()
  WHERE id = p_member_id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    p_household_id,
    v_uid,
    'household.member_updated',
    'household_member',
    p_member_id,
    jsonb_build_object('role', p_role, 'status', p_status)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.vita_update_member_role(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_update_member_role(uuid, uuid, text, text) TO authenticated;
COMMIT;
