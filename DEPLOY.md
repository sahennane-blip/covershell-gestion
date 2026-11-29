# CoverShell Gestion — hébergement Cloudflare

Application : Next.js-compatible (vinext) sur Cloudflare Workers + base D1.

## Build et déploiement (Cloudflare Workers Builds, branche `main`)

- **Build command** : `npx -y pnpm@11.25.0 install --frozen-lockfile && node scripts/run-framework.mjs build`
- **Deploy command** : `npx wrangler d1 migrations apply DB --remote --config dist/server/wrangler.json && npx wrangler deploy --config dist/server/wrangler.json --var HOSTING:cloudflare`
- La base D1 de production (`covershell`) est déjà référencée dans `vite.config.ts` pour les builds Cloudflare (`WORKERS_CI`). `D1_DATABASE_ID` / `WORKER_NAME` permettent de la surcharger.
- `HOSTING=cloudflare` (ajouté au déploiement) : tant que l’accès Cloudflare n’est pas configuré, le site refuse toute connexion.

Chaque push sur `main` reconstruit et redéploie le site ; les migrations SQL de `drizzle/` sont appliquées avant le déploiement.

## Variables du Worker (Settings → Variables and Secrets)

| Nom | Rôle |
| --- | --- |
| `CF_ACCESS_TEAM_DOMAIN` | ex. `covershell.cloudflareaccess.com` — active la vérification Cloudflare Access |
| `CF_ACCESS_AUD` | « Application Audience (AUD) Tag » de l’application Access |
| `SHOPIFY_WEBHOOK_SECRET` (secret) | clé de signature des webhooks Shopify |

Sans `CF_ACCESS_TEAM_DOMAIN`, le site accepte les en-têtes `oai-authenticated-user-*` (mode ChatGPT Sites / tests locaux) : **ne jamais déployer sur Cloudflare sans cette variable.**

## Accès

Cloudflare Zero Trust → Access → application « self-hosted » sur l’URL du Worker, politique « Allow » pour :
sahennane@gmail.com, ayman.amezgar@gmail.com, tazzitwael@gmail.com.
Ajouter une politique « Bypass » pour le chemin `/api/shopify/webhook` (authentifié par signature HMAC).

## Shopify

Shopify → Paramètres → Notifications → Webhooks → « Création de commande », format JSON,
URL `https://<site>/api/shopify/webhook`. Copier la clé de signature affichée dans `SHOPIFY_WEBHOOK_SECRET`.

## Migration des données (une seule fois)

`POST /api/admin/import` (propriétaire uniquement, base vide) avec le JSON servi par l’ancien site :
`/api/data` (orders, expenses, inventory), `/api/workflow` (flows, artworks, units, settings, events) et
`/api/associate-contributions` (entries → contributions).

## Tests

```
node scripts/run-framework.mjs build
python3 tests/ops.integration.py        # nouveaux flux (édition, TAWSSIL, encaissements, retours, webhook, Access)
python3 tests/simple-workflow.integration.py
python3 tests/contributions.integration.py
```
