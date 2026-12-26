#!/usr/bin/env bash
# Testa o banco num Postgres local/CI: instala o schema.sql do zero, reaplica
# as migrations 015/016/017/018/019/020/021 (precisam ser idempotentes) e roda os testes de RLS.
#
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres ./tests/sql/rodar.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

DB="${TEST_DB:-gestao_equipe_teste}"
case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1) ;;
  *) echo "Os testes de RLS exigem PostgreSQL local; PGHOST remoto foi recusado." >&2; exit 1 ;;
esac
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"

"${PSQL[@]}" -d "$DB" -f tests/sql/00-supabase-stub.sql
echo "→ schema.sql";              "${PSQL[@]}" -d "$DB" -f schema.sql >/dev/null 2>&1 || { "${PSQL[@]}" -d "$DB" -f schema.sql; exit 1; }
echo "→ migration 015 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/015-perfis-e-views-publicas.sql >/dev/null 2>&1
echo "→ migration 016 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/016-fecha-leitura-publica.sql >/dev/null 2>&1
echo "→ migration 017 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/017-ocorrencias.sql >/dev/null 2>&1
echo "→ migration 018 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/018-web-push.sql >/dev/null 2>&1
echo "→ migration 019 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/019-push-coletivo.sql >/dev/null 2>&1
echo "→ migration 020 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/020-push-opt-in-equipe.sql >/dev/null 2>&1
echo "→ migration 021 (reaplicada)"; "${PSQL[@]}" -d "$DB" -f migrations/021-acesso-push-por-celular.sql >/dev/null 2>&1
echo "→ testes de RLS"
"${PSQL[@]}" -d "$DB" -f tests/sql/90-rls.sql 2>&1 | grep -E 'FALHOU|ERROR|passaram' | tee /tmp/rls.out
grep -q 'passaram' /tmp/rls.out
