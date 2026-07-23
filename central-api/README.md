# Lead Scraper Central API

Central backend API for Lead Scraper built with Node.js, Express, and MySQL.

## Features
- **Auth Verification (`POST /auth/verify`)**: Validates user credentials and returns session token.
- **Leads Upload (`POST /leads/upload`)**: Batch uploads leads with global deduplication.
- **Leads Fetch (`GET /leads/get`)**: Filtering by date range, search query, industry, pagination.
- **Leads Stats (`GET /leads/stats`)**: Metric strip counters.
- **Health Check (`GET /health`)**: Server and database connection health check.

## Environment Variables

When deploying on **Railway**, database environment variables (`MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, `MYSQLDATABASE`) are automatically injected if you attach a Railway MySQL database service. Alternatively, set custom environment variables:

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | API server port | `3001` |
| `DB_HOST` | MySQL hostname | `localhost` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_USER` | MySQL user | `root` |
| `DB_PASSWORD` | MySQL password | `""` |
| `DB_NAME` | MySQL database name | `railway` |

## Migration

Run database migration to initialize `users` and `leads` tables:

```bash
npm run migrate
```

## Running Locally

```bash
npm install
npm run dev
```
