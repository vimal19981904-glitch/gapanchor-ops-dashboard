# GapLink WhatsApp CRM Worker (Oracle Cloud Always-Free VM)

This standalone service runs the persistent workloads that Vercel Serverless Functions cannot keep open:

1. **Baileys WhatsApp Session Manager (`src/session/manager.ts`)**: Persistent WebSocket connections per `WhatsAppAccount`, Postgres-backed Signal auth state (`src/session/session.store.ts`), QR streaming to Postgres + Redis Pub/Sub, automatic exponential reconnect backoff, and a 2-minute watchdog with 5-minute stale-socket recovery.
2. **BullMQ Broadcast Worker (`src/workers/broadcast.worker.ts`)**: Throttled multi-recipient WhatsApp dispatch, `{{name}}` / `{{phone}}` personalization, live `PAUSED` / `CANCELLED` mid-batch stops, and 10-second scheduled campaign dispatching.
3. **Task Cycle Housekeeping Processor (`src/workers/task-cycle.worker.ts`)**: Repeatable 60-second BullMQ job that escalates overdue tasks (`LOW -> MEDIUM -> HIGH -> URGENT`), expires past-deadline tasks, and spawns recurring task instances (`DAILY`, `WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`, `CUSTOM_DAYS`).

## Deploying on Oracle Cloud Always-Free Ubuntu VM

1. SSH into your Oracle Cloud Ubuntu instance and clone/copy the repository (or the `worker/` directory + `prisma/schema.prisma`):
   ```bash
   cd dashboard/worker
   cp .env.example .env
   ```
2. Edit `.env` with your Supabase `DATABASE_URL` and a strong `SESSION_ENCRYPTION_KEY`.
3. Run the automated setup script:
   ```bash
   chmod +x deploy-oracle.sh
   ./deploy-oracle.sh
   ```
4. Verify worker health & logs:
   ```bash
   curl http://127.0.0.1:4001/health
   pm2 logs gaplink-wacrm-worker
   ```
