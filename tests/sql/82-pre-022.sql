-- Conta e inscrição fictícias criadas antes da migration 022.
INSERT INTO auth.users (id, phone)
VALUES ('00000000-0000-0000-0000-0000000000f7', '+5511999999999');
UPDATE public.perfis SET telefone_login = '+5511999999999', push_habilitado = true
  WHERE user_id = '00000000-0000-0000-0000-0000000000f7';
INSERT INTO public.push_inscricoes (id, user_id, endpoint, p256dh, auth_secret)
VALUES ('60000000-0000-0000-0000-000000000007',
  '00000000-0000-0000-0000-0000000000f7',
  'https://fcm.googleapis.com/fcm/send/inscricao-anterior-022', repeat('A', 87), repeat('B', 22));
