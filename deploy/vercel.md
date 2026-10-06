# Deploying the web app on Vercel

The web app (`apps/web`) runs on Vercel. The API runs on the Oracle server (see `deploy/setup-vm.sh`). In production the browser calls the API directly at `https://api.<your-domain>`, so Vercel never proxies API traffic.

## 1. Import the project

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Set these project settings:

| Setting | Value |
| --- | --- |
| Framework preset | Next.js |
| Root directory | `apps/web` |
| Install command | `pnpm install --frozen-lockfile` |
| Build command | `pnpm build` (default) |
| Node.js version | 22.x or newer |

Vercel finds `pnpm-lock.yaml` at the repository root by itself. Keep "Include files outside the root directory" switched on.

## 2. Environment variables

| Name | Value | Environments |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://api.<your-domain>` | Production (and Preview if you want previews to use the live API) |
| `NEXT_PUBLIC_CONTROLLER_NAME` | Your full name (the person responsible for the data) | All |
| `NEXT_PUBLIC_CONTACT_EMAIL` | The address people write to about privacy and takedowns | All |

`NEXT_PUBLIC_` values are built into the pages, so redeploy after changing them. The last two appear in the footer, the About page, the privacy notice and the terms.

## 3. Domain

In Vercel, open **Settings → Domains** and add `<your-domain>` and `www.<your-domain>`. Then add these records in Cloudflare, all set to **DNS only** (grey cloud):

| Type | Name | Content |
| --- | --- | --- |
| A | `@` | `76.76.21.21` |
| CNAME | `www` | `cname.vercel-dns.com` |
| A | `api` | the Oracle VM's public IP |

Vercel issues the HTTPS certificate for the web app. Caddy on the server issues the one for `api.<your-domain>`.

## 4. Check

- `https://<your-domain>/events` loads.
- In the browser's network panel, API requests go to `https://api.<your-domain>/api/...`.
- Sign in with Google or Microsoft, then reload: you stay signed in. The `bn_session` cookie shows domain `<your-domain>`.

## Preview deployments

Preview URLs (`*.vercel.app`) are a different site from `<your-domain>`, so sign-in cookies do not work there against the production API. Use previews for reviewing pages; test sign-in on the real domain.
