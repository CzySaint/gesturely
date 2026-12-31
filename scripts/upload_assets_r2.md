# Hosting large files on Cloudflare R2

Optional. Without it, trackers come from Google's CDN and trained models from `public/models`.
Use it to serve everything from one place, or when a model is too big for Git (100 MiB limit).

1. Create a bucket, such as `gesturely-assets`, in the Cloudflare dashboard. R2 has a free tier; check its current limits there.
2. Turn on public access for it: a custom domain, or the `r2.dev` address for testing.
3. Add this CORS rule, with your own site addresses:

   ```json
   [{ "AllowedOrigins": ["https://YOUR-SITE.vercel.app", "http://localhost:3000"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["*"], "ExposeHeaders": ["Content-Length"], "MaxAgeSeconds": 86400 }]
   ```

4. Sign in with `npx wrangler login`, then run:

   ```bash
   scripts/upload_assets_r2.sh gesturely-assets
   ```

5. Set `NEXT_PUBLIC_ASSET_BASE_URL` to the public address and redeploy.

If the bucket is down or a file is missing, the app falls back to the original source.
Never upload recordings or datasets: the bucket is public.
