-- Dados fictícios no estado 020, antes da atualização.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000e5', 'gestor-antigo@teste'),
  ('00000000-0000-0000-0000-0000000000f6', 'operador-antigo@teste');
UPDATE public.perfis SET papel = 'gestor'
  WHERE user_id = '00000000-0000-0000-0000-0000000000e5';
INSERT INTO public.push_inscricoes (id, user_id, endpoint, p256dh, auth_secret)
VALUES ('60000000-0000-0000-0000-000000000006',
  '00000000-0000-0000-0000-0000000000f6',
  'https://fcm.googleapis.com/fcm/send/inscricao-antiga', repeat('A', 87), repeat('B', 22));
