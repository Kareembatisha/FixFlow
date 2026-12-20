# Putting FixFlow online

Three pieces: the PostgreSQL database, the NestJS API, and the Angular site. Free plans and their
limits change often, so check each provider's current page before you pick one.

| Piece | Examples |
| --- | --- |
| Database | Neon, Supabase, Render PostgreSQL, Railway |
| API | Render, Railway, Fly.io |
| Frontend | Vercel, Netlify, Cloudflare Pages |

## 1. Database

Create a PostgreSQL database and keep its host, port, user, password and database name.
If the provider requires SSL (Neon and most others do), set `DB_SSL=true` on the API.

## 2. API (backend)

Build and start commands:

```
build:  npm ci && npm run build && npm run migration:run
start:  npm run start:prod
```

`npm ci` must install the dev dependencies too, because the migration command uses `ts-node`
(leave `NODE_ENV` unset until the build is done, or use `npm ci --include=dev`).

Environment variables (set them in the provider's dashboard, never in the repository):

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` (also turns Swagger off) |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | from your database |
| `DB_SSL` | `true` if the database needs SSL |
| `JWT_SECRET` | a random string of 32+ characters |
| `CORS_ORIGINS` | the exact address of the frontend, e.g. `https://fixflow.vercel.app` |
| `ADMIN_FULL_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the first admin (password 12+ chars) |

After the first deploy, run once from the provider's shell (or from your computer with the same
variables): `npm run seed:admin` and `npm run seed:service-types`.

`seed:demo` refuses to run when `NODE_ENV=production`. To show demo data on a public demo, run it
once from your computer with `NODE_ENV` unset, pointing at the demo database.

### Uploaded photos

Photos are saved in the API's `uploads/` folder (`UPLOAD_DIR`). Many free hosts wipe the disk when
the service restarts or redeploys, so **photos can disappear**. Options: attach a persistent disk
to the service, or move uploads to Cloudinary / S3 / Supabase Storage (the storage code is isolated
in `AttachmentsService`).

## 3. Frontend

1. Put the API address in `frontend/src/environments/environment.ts`:
   `apiUrl: 'https://<your-api>.onrender.com/api'`.
2. Build: `npm ci && npm run build`. Publish the folder `dist/<app-name>/browser`.
3. Add a rewrite so every path serves `index.html` (otherwise refreshing `/my-requests` gives 404).
   - Vercel: `frontend/vercel.json` is included, with the rewrite.
   - Netlify / Cloudflare Pages: add a file `public/_redirects` containing `/*  /index.html  200`.

## 4. Check it

Open the site on your phone: sign in, create a request, then follow it through with the supervisor
and technician accounts. Make sure no secret is in the repository (`git log -p | grep -i secret`).
