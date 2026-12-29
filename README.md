# Sportstossbook

Live cricket toss platform built with React, Vite, Express, Drizzle ORM, and PostgreSQL (with Neon serverless support).

## Environment Variables

Copy `.env.example` to `.env` and set the required values (never commit real secrets):

- `DATABASE_URL` — PostgreSQL connection string (`sslmode=require` recommended for Neon/Render)
- `AUTH_SECRET` / `SESSION_SECRET` — strong random secrets for signed session tokens
- `ADMIN_PASSWORD` — password for the default `admin` account
- `TELEGRAM_BOT_TOKEN` — Telegram bot token from `@BotFather`
- `TELEGRAM_CHANNEL_ID` — numeric Telegram channel ID (for example `-1002299395606`)
- `TELEGRAM_WEBHOOK_SECRET` — random secret token sent by Telegram in `x-telegram-bot-api-secret-token`
- `CRON_SECRET` — random secret protecting `/api/cron/verify-toss`

## Automatic Telegram Toss Settlement

1. Incoming `channel_post` and `edited_channel_post` updates are verified at `POST /api/webhook/telegram` using the `x-telegram-bot-api-secret-token` header and `TELEGRAM_CHANNEL_ID`.
2. Detected toss winners are held in `pending_verification` for **5 minutes** before settling.
3. If an edited message changes the winning team during the window, the match moves to `conflict_hold` for manual admin review.
4. `GET`/`POST /api/cron/verify-toss` (protected by `Authorization: Bearer <CRON_SECRET>` or `?secret=<CRON_SECRET>`) atomically settles due matches when **Auto-Settle from Telegram** is enabled in Admin Settings. Persistent servers also run this check automatically every 30 seconds.

### Registering the Webhook

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<YOUR_DOMAIN>/api/webhook/telegram",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>",
    "allowed_updates": ["channel_post", "edited_channel_post"]
  }'
```

## Scripts

- `npm run dev` — start Express + Vite development server on port 3000
- `npm run build` — build frontend bundle and server output
- `npm test` — run unit tests and API end-to-end tests
