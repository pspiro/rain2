#!/usr/bin/env bash
# Assemble the deployable Lambda asset consumed by ApiStack
# (lambda.Code.fromAsset('../../backend/lambda-pkg')).
#
# Plain `tsc` output is not deployable on its own: it has no node_modules and no
# Prisma query engine. This produces a self-contained, symlink-free package:
#   lambda-pkg/dist/*            compiled app (handler = dist/lambda.handler)
#   lambda-pkg/prisma/...        init migration SQL (run via the rain.migrate event)
#   lambda-pkg/node_modules/*    production deps, flat (hoisted) — no pnpm symlinks
#   lambda-pkg/node_modules/.prisma/client/libquery_engine-rhel-openssl-3.0.x.so.node
#
# Run from the repo root: bash packages/backend/scripts/build-lambda-asset.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."   # repo root

PKG=packages/backend/lambda-pkg
PRISMA_VER_DIR=$(ls -d node_modules/.pnpm/@prisma+client@* | head -1)

echo "==> Building shared + backend (incl. prisma generate with linux engine)"
pnpm --filter @rain2/shared build
pnpm --filter @rain2/backend build

echo "==> Assembling flat production node_modules into $PKG"
rm -rf "$PKG"
npm_config_node_linker=hoisted pnpm --filter @rain2/backend deploy --prod --legacy "$PKG"

echo "==> Materializing generated Prisma client + linux engine"
cp -r "$PRISMA_VER_DIR/node_modules/.prisma" "$PKG/node_modules/.prisma"
# Drop the Windows engine — the Lambda runtime only needs the rhel one.
rm -f "$PKG"/node_modules/.prisma/client/query_engine-windows.dll.node*

echo "==> Pruning to stay under Lambda's 250 MB unzipped limit"
# Dev-only / runtime-unused: the Prisma CLI, TS types, .bin shims, and the
# Swagger UI bundle (the Lambda's createApp() never mounts Swagger — only the
# local main.ts does). Then strip type decls, docs, and sourcemaps.
rm -rf "$PKG"/node_modules/prisma "$PKG"/node_modules/@types \
       "$PKG"/node_modules/.bin "$PKG"/node_modules/swagger-ui-dist
find "$PKG"/node_modules -name "*.d.ts" -delete 2>/dev/null || true
find "$PKG"/node_modules -name "*.md"   -delete 2>/dev/null || true
find "$PKG"/node_modules -name "*.map"  -delete 2>/dev/null || true

echo "==> Sanity checks"
test -f "$PKG/dist/lambda.js"
test -f "$PKG/prisma/migrations/0001_init/migration.sql"
test -f "$PKG/node_modules/.prisma/client/libquery_engine-rhel-openssl-3.0.x.so.node"
test -z "$(find "$PKG/node_modules" -type l)"   # no symlinks
echo "==> Lambda asset ready at $PKG"
