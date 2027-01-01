#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm exec tsc -p e2e

# Build from local sources without reading app .env files or sharing build outputs.
unset NODE_ENV VERCEL DOTENV_CONFIG_PATH CRON_SECRET STRIPE_WEBHOOK_SECRET
unset "${!STORE_@}" "${!NEXT_PUBLIC_@}"
export NEXT_TELEMETRY_DISABLED=1
export NEXT_PUBLIC_STOREFRONT_CATALOG_URL=http://127.0.0.1:18004
export NEXT_PUBLIC_ADMIN_CATALOG_URL="$NEXT_PUBLIC_STOREFRONT_CATALOG_URL"
export STORE_CHECKOUT_RETURN_ORIGIN=http://127.0.0.1:13000
export STORE_ADMIN_ORIGIN=http://127.0.0.1:13001
export NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_e2e_placeholder

E2E_DIR=$(mktemp -d "$PWD/.e2e-XXXXXXXX")
export E2E_DIR
container=''
cleanup() {
  if [[ -n "$container" ]]; then
    docker stop "$container" >/dev/null || echo "Check test container $container" >&2
  fi
  if [[ "$E2E_DIR" == "$PWD"/.e2e-???????? ]]; then
    rm -r -- "$E2E_DIR"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir "$E2E_DIR"/{client,admin,store-api}
for app in client admin; do
  cp -R "apps/$app"/{src,public,next.config.ts,postcss.config.mjs,tsconfig.json,package.json} "$E2E_DIR/$app/"
done
cp -R apps/store-api/{src,prisma,prisma.config.ts,nest-cli.json,tsconfig*.json,package.json} "$E2E_DIR/store-api/"
mkdir "$E2E_DIR/store-api/test"
cp apps/store-api/test/{seed-e2e-accounts,e2e-environment,start-e2e}.ts "$E2E_DIR/store-api/test/"
for app in store-api client admin; do
  ln -s "$PWD/apps/$app/node_modules" "$E2E_DIR/$app/node_modules"
done

pnpm --filter @repo/types build
for app in client admin; do
  (cd "$E2E_DIR/$app" && node_modules/.bin/next build)
done

# Only the new container's random loopback port can be used for migrations and seeds.
password=$(node -p 'crypto.randomUUID()')
container=$(POSTGRES_PASSWORD="$password" docker run --rm -d \
  --tmpfs /var/lib/postgresql -p 127.0.0.1::5432 \
  -e POSTGRES_DB=store_e2e -e POSTGRES_PASSWORD postgres:18.4)
endpoint=$(docker port "$container" 5432/tcp)
if [[ ! "$endpoint" =~ ^127\.0\.0\.1:[0-9]+$ ]]; then
  echo 'Expected a loopback port for the test database' >&2
  exit 1
fi
export STORE_DATABASE_URL="postgresql://postgres:$password@$endpoint/store_e2e"
deadline=$((SECONDS + 30))
until docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres -d store_e2e; do
  if (( SECONDS >= deadline )); then
    echo 'Test PostgreSQL did not start' >&2
    exit 1
  fi
  sleep 1
done

E2E_ADMIN_PASSWORD=$(node -p 'crypto.randomUUID()')
E2E_CUSTOMER_PASSWORD=$(node -p 'crypto.randomUUID()')
export E2E_ADMIN_PASSWORD E2E_CUSTOMER_PASSWORD
(
  cd "$E2E_DIR/store-api"
  export PATH="$PWD/node_modules/.bin:$PATH"
  prisma generate
  nest build
  prisma migrate deploy
  prisma db seed
  tsx test/seed-e2e-accounts.ts
)
E2E_WEBHOOK_SECRET=$(node -p '"whsec_e2e_" + crypto.randomUUID()')
E2E_CLOUDINARY_SECRET=$(node -p 'crypto.randomUUID()')
export E2E_WEBHOOK_SECRET E2E_CLOUDINARY_SECRET
pnpm exec playwright test "$@"
