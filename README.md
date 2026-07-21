# LedgerBook API Backend

Express.js REST API with Prisma ORM and Neon PostgreSQL database.

## Local Setup
1. Copy `.env.example` to `.env` and fill in your `DATABASE_URL` and `JWT_SECRET`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client & sync database:
   ```bash
   npm run db:generate
   npm run db:push
   ```
4. Seed initial data (admin user):
   ```bash
   npm run seed
   ```
5. Start development server:
   ```bash
   npm run dev
   ```

## Deploying to Render
1. Push this `backend` repository to GitHub.
2. Log in to [Render Dashboard](https://dashboard.render.com/) and create a new **Web Service**.
3. Connect your GitHub repository.
4. Set settings:
   - **Environment**: `Node`
   - **Build Command**: `npm install && npx prisma generate && npx prisma db push`
   - **Start Command**: `node index.js`
5. Add Environment Variables:
   - `DATABASE_URL`: Your Neon PostgreSQL Connection URL.
   - `JWT_SECRET`: Secret string for JWT signatures.
   - `PORT`: `10000` (or leave default for Render).
6. Under **Health Check Path**, enter `/health` or `/api/health`.
