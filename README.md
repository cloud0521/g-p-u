# Cloyd & Cyrin Wedding Guest Photo Upload

The guest photo upload uses the Polaroid Keepsakes React page, a secure Vercel serverless endpoint, and a private Google Drive folder. Guests never sign in and never receive Google credentials.

## Local development

1. Copy `.env.example` to `.env` and fill in the server-only Google variables.
2. Install dependencies with `npm install`.
3. Start the Vite app with `npm run dev`.

The upload API is `POST /api/upload-session`. It creates a Google Drive resumable session, and the browser sends the original image directly to that session URL. Images are not compressed or routed through Vercel.

## Google Cloud and Drive setup

1. In Google Cloud Console, enable **Google Drive API** and configure the OAuth consent screen.
2. Create an OAuth 2.0 **Web application** client. Add `http://localhost:5173` as an authorized JavaScript origin while testing.
3. Authorize the Google account that owns the wedding folder and request the narrow `https://www.googleapis.com/auth/drive.file` scope. Exchange the authorization code for an offline refresh token; store that refresh token only in Vercel.
4. Create a private Drive folder named `Cloyd & Cyrin — Wedding Memories`, copy its folder ID from the URL, and set it as `GOOGLE_DRIVE_FOLDER_ID`.
5. Add the Google variables from `.env.example` to Vercel Production. Use a production OAuth consent configuration, not a temporary test-only account.

## Production checklist

- Import the GitHub repository into Vercel and keep the detected Vite settings.
- Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`, and `GOOGLE_WEDDING_BUDGET_BYTES` in Vercel Project Settings → Environment Variables. Never prefix these with `VITE_`.
- Deploy; `vercel.json` provides the SPA fallback required by `/photos/EVENTCODE` links.
- Test original-quality selection, upload, retry, and the five-photo limit on iOS Safari and Android Chrome.
- Use the final HTTPS event URL when generating the QR.
- Print a short URL below the QR as a fallback.

## Printable QR

After deployment, generate a high-error-correction SVG:

```powershell
npm run qr -- https://your-domain.com/photos/EVENTCODE wedding-qr.svg
```

Keep the QR at least 5 cm wide, preserve its white margin, and test the printed proof from several phones before the wedding.

## Private admin and LED control

Set `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, and `DISPLAY_ACCESS_KEY` as server-only variables. Open `/admin` for the private dashboard. Pair the LED browser with `/ledDisplay?displayKey=...`; the display key is not a Google credential.

The dashboard recursively lists image files in the configured wedding folder and writes `display-state.json` into that same folder. The display polls that state and supports welcome, single-photo, slideshow, and blackout modes.

## Storage and Supabase note

The API validates file type/size, applies a best-effort IP rate limit, checks the configurable 8 GB wedding budget, uploads directly into the configured wedding folder, and stores guest metadata in Drive file descriptions/app properties. Without a database, simultaneous requests can race slightly when enforcing the budget.

The guest upload path no longer calls Supabase Edge Functions, Supabase Storage, or Supabase database tables. The legacy owner portal and its Supabase integration remain until the owner gallery is migrated to Drive separately.
# g-p-u
