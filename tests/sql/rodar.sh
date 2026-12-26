#!/bin/sh
# Executa schema, migrations e RLS em uma base local descartável criada por este script.
# Nunca aponta para um servidor remoto nem remove uma base já existente.
set -eu
cd "$(dirname "$0")/../.."

DB="${TEST_DB:-gestao_equipe_teste_$$}"
case "$DB" in
  ''|*[!a-zA-Z0-9_]*) echo 'Nome da base de teste inválido.' >&2; exit 1 ;;
esac
case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1) ;;
  *) echo 'Os testes de RLS exigem PostgreSQL local; PGHOST remoto foi recusado.' >&2; exit 1 ;;
esac

psql_test() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }
if [ "$(psql_test -d postgres -At -c "SELECT 1 FROM pg_database WHERE datname = '$DB'")" = 1 ]; then
  echo 'A base de teste já existe; nenhum dado foi removido.' >&2
  exit 1
fi
psql_test -d postgres -c "CREATE DATABASE \"$DB\"" >/dev/null
LOG="$(mktemp)"
cleanup() {
  psql_test -d postgres -c "DROP DATABASE IF EXISTS \"$DB\"" >/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT

run_file() {
  echo "→ $1"
  if ! psql_test -d "$DB" -f "$2" >"$LOG" 2>&1; then
    tail -n 30 "$LOG" >&2
    exit 1
  fi
}

run_file 'stub Supabase' tests/sql/00-supabase-stub.sql
run_file 'schema.sql' "${SCHEMA_FILE:-schema.sql}"
for version in 015 016 017 018 019 020 021 022; do
  case "$version" in
    015) file=migrations/015-perfis-e-views-publicas.sql ;;
    016) file=migrations/016-fecha-leitura-publica.sql ;;
    017) file=migrations/017-ocorrencias.sql ;;
    018) file=migrations/018-web-push.sql ;;
    019) file=migrations/019-push-coletivo.sql ;;
    020) file=migrations/020-push-opt-in-equipe.sql ;;
    021) file=migrations/021-acesso-push-por-celular.sql ;;
    022) file=migrations/022-acesso-push-por-codigo.sql ;;
  esac
  if [ "$version" = 021 ] && [ -n "${PRE_021_FILE:-}" ]; then
    run_file 'dados anteriores à 021' "$PRE_021_FILE"
  fi
  run_file "migration $version reaplicada" "$file"
  if [ "$version" = 021 ] && [ -n "${POST_021_FILE:-}" ]; then
    run_file 'preservação após a 021' "$POST_021_FILE"
  fi
  if [ "$version" = 021 ] && [ -n "${PRE_022_FILE:-}" ]; then
    run_file 'dados anteriores à 022' "$PRE_022_FILE"
  fi
  if [ "$version" = 022 ] && [ -n "${POST_022_FILE:-}" ]; then
    run_file 'preservação após a 022' "$POST_022_FILE"
  fi
done
run_file 'testes de RLS' tests/sql/90-rls.sql
grep -E 'FALHOU|ERROR|passaram' "$LOG"
grep -q 'passaram' "$LOG"
