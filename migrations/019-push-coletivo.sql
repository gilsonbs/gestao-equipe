-- 019: reserva atômica de teste coletivo, sem alterar inscrições existentes.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '018') THEN
    RAISE EXCEPTION 'Aplique a migration 018 antes da 019.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.push_disparos_coletivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gestor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz,
  estado text NOT NULL DEFAULT 'em_andamento'
    CHECK (estado IN ('em_andamento', 'concluido', 'parcial')),
  total_previsto integer NOT NULL CHECK (total_previsto BETWEEN 1 AND 100),
  aceitos integer NOT NULL DEFAULT 0 CHECK (aceitos >= 0),
  falhos integer NOT NULL DEFAULT 0 CHECK (falhos >= 0),
  expirados integer NOT NULL DEFAULT 0 CHECK (expirados >= 0)
);
CREATE INDEX IF NOT EXISTS idx_push_disparos_coletivos_data
  ON public.push_disparos_coletivos(criado_em DESC);
ALTER TABLE public.push_disparos_coletivos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_disparos_coletivos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.push_disparos_coletivos TO service_role;

CREATE OR REPLACE FUNCTION public.reservar_teste_push_coletivo(p_gestor_id uuid, p_total integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  -- Apenas a Edge Function com service_role pode reservar. O lock serializa
  -- requisições simultâneas e o histórico impõe intervalo móvel de 24 horas.
  IF p_total NOT BETWEEN 1 AND 100 OR NOT EXISTS (
    SELECT 1 FROM public.perfis WHERE user_id = p_gestor_id AND papel = 'gestor'
  ) THEN
    RAISE EXCEPTION 'Gestor ou total inválido.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(190019, 1);
  IF EXISTS (SELECT 1 FROM public.push_disparos_coletivos
    WHERE criado_em > now() - interval '24 hours') THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.push_disparos_coletivos (gestor_id, total_previsto)
  VALUES (p_gestor_id, p_total) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.reservar_teste_push_coletivo(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_teste_push_coletivo(uuid, integer) TO service_role;

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('019', 'Reserva e limite de teste coletivo Web Push')
ON CONFLICT (versao) DO NOTHING;
COMMIT;
