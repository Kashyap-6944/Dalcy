# Publy Frontend

Next.js 15 app for the Publy YC demo.

```bash
npm install
npm run dev
```

→ http://localhost:3000

The deployment dashboard is available at `/dashboard`. It proxies API requests
to `PUBLY_API_ORIGIN` (defaults to `http://localhost:4000`). Set
`NEXT_PUBLIC_SITE_URL` to the public origin used for metadata and SSR share
URLs. Set `NEXT_PUBLIC_DEPLOYMENT_API_BASE_URL` only when the browser should
call a different API host directly.

See `docs/operations.md` for production configuration.
