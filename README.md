# 🏢 HR Management API

A RESTful API for managing employees, departments, and time entries, built with NestJS, TypeORM, and JWT authentication.

> **Note:** For the full endpoint-by-endpoint reference, see the interactive Swagger docs at `/api`, which always reflect the actual code.

## 📋 Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
- [Environment Variables](#-environment-variables)
- [Running the Application](#-running-the-application)
- [First Admin Account](#-first-admin-account)
- [API Documentation](#-api-documentation)
- [Project Structure](#-project-structure)
- [API Endpoints](#-api-endpoints)
- [Time Entries & Excel Import](#-time-entries--excel-import)
- [Pagination](#-pagination)
- [Database](#-database)
- [Roles & Permissions](#-roles--permissions)
- [Roadmap](#-roadmap)

---

## ✨ Features

### 🔐 Authentication & Authorization

- JWT access-token authentication (stateless, `Authorization: Bearer <token>`)
- Role-based access control (`admin`, `user`) via a global `RolesGuard`
- Global `JwtAuthGuard` with `@Public()` opt-out for open routes
- Secure password hashing with bcrypt
- Self-service registration always creates regular users (role/`isActive` fields sent by clients are ignored)
- Privilege-escalation protection: regular users cannot change their own `role` or `isActive`

### 👥 User Management

- User registration and login (public)
- User CRUD (admin) and self-profile management (authenticated users)
- `GET /users/me` shortcut for the current user

### 🏢 Department Management

- Create, read, update, delete departments
- Employee counts per department

### 👨‍💼 Employee Management

- Employee CRUD with department assignment
- Algerian phone-number validation (`^0[5-7][0-9]{8}$`)
- Employees-per-department listing, employee-overview statistics

### ⏱️ Time Entries

- Manual CRUD for work-time entries (one per employee per day)
- Derived status per entry: `COMPLETE`, `INCOMPLETE`, `INVALID`
- Statistics overview, date-range and per-employee queries
- Bulk delete
- **Excel import** (all-or-nothing transactional) from a downloadable `.xlsx` template

### 📊 Cross-cutting

- **Pagination**: all list endpoints (nestjs-paginate: `page`, `limit`, `sortBy`, `search`, `filter.*`)
- **Filtering & sorting**: per-endpoint allowlists
- **Validation**: global `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`), unknown properties rejected with 400
- **Serialization**: response DTOs exclude sensitive fields (e.g., password hashes)
- **Error mapping**: database unique-constraint violations mapped to HTTP 409
- **Environment validation**: zod schema validated at bootstrap, fail-fast in every environment

---

## 🛠️ Tech Stack

- **Framework**: [NestJS](https://nestjs.com/) 11
- **Language**: TypeScript 5
- **Database**: SQLite (dev) / MySQL, MariaDB, or PostgreSQL (via `DB_TYPE` env var)
- **ORM**: [TypeORM](https://typeorm.io/) 0.3
- **Authentication**: JWT (Passport)
- **Validation**: class-validator, class-transformer; zod for environment variables
- **Excel**: [ExcelJS](https://github.com/exceljs/exceljs) (template export + import)
- **Documentation**: Swagger/OpenAPI
- **Password Hashing**: bcrypt

---

## 📦 Prerequisites

- Node.js >= 20.x
- npm >= 9.x
- One of: SQLite (dev, file-based — nothing to install) / MySQL / MariaDB / PostgreSQL

---

## 🚀 Installation

```bash
git clone https://github.com/hmed82/hr-management.git
cd hr-management
npm install
cp .env.example .env
# then edit .env (see below)
npm run seed   # creates the first admin account
```

---

## 🔧 Environment Variables

All variables are validated at bootstrap with a zod schema — the app fails fast with a clear message rather than starting with invalid configuration.

```env
# Application
PORT=3000
NODE_ENV=development

# Database — DB_TYPE selects the driver: sqlite | mysql | mariadb | postgres
DB_TYPE=sqlite
DB_DATABASE=db.sqlite
# For server databases (mysql/mariadb/postgres), instead provide:
# DB_HOST=localhost
# DB_PORT=3306
# DB_USERNAME=your_db_user
# DB_PASSWORD=your_db_password
# DB_NAME=hr_management
# Or a single connection string for Postgres (managed providers):
# DATABASE_URL=postgres://user:password@host/db?sslmode=require
# DB_SSL=true               # required by managed providers (Neon, Render Postgres)
DB_SYNCHRONIZE=false      # MUST stay false in production (bootstrap refuses to start otherwise)

# JWT Configuration
JWT_SECRET=change-me-to-a-long-random-string
JWT_EXPIRES_IN=3600s

# Security
BCRYPT_SALT_ROUNDS=10

# CORS
CORS_ORIGIN=http://localhost:3000
CORS_METHODS=GET,HEAD,PUT,PATCH,POST,DELETE
CORS_ALLOWED_HEADERS=Content-Type,Accept,Authorization
CORS_CREDENTIALS=true
CORS_MAX_AGE=3600

# Excel import limits
MAX_FILE_SIZE=10485760                       # 10 MB
ALLOWED_MIME_TYPES=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel

# First admin account (used by `npm run seed`)
ADMIN_EMAIL=admin@hr.local
ADMIN_PASSWORD=Admin123!
```

### 🔐 Security Notes

- **NEVER** commit `.env` to version control
- Change default JWT secrets in production (min 32 random characters)
- Set `DB_SYNCHRONIZE=false` in production — the app refuses to start otherwise
- There is **no refresh token** flow; set `JWT_EXPIRES_IN` to your acceptable session length

---

## ▶️ Running the Application

```bash
# Development
npm run start:dev        # http://localhost:3000

# Production
npm run build
npm run start:prod

# Debug
npm run start:debug
```

---

## 🔑 First Admin Account

There is no self-service admin bootstrap. Create the first admin with the seed script:

```bash
ADMIN_EMAIL=admin@hr.local ADMIN_PASSWORD=Admin123! npm run seed
```

After that, additional admins can only be created through `POST /users` or `PATCH /users/:id` with an existing admin account.

---

## 📚 API Documentation

Interactive Swagger documentation: **http://localhost:3000/api**

---

## 📁 Project Structure

```
src/
├── auth/                      # Auth module (register/login/me, guards, JWT strategy, DTOs)
├── users/                     # User module (CRUD, self-service, current-user decorator)
├── departments/               # Department module (CRUD, employee-count)
├── employees/                 # Employee module (CRUD, per-department, stats)
├── time-entries/              # Time entries (CRUD, stats, Excel import/export, bulk delete)
├── common/                    # Guards, interceptors, decorators, utils (db-errors)
├── config/                    # zod env validation schema (env.validation.ts)
├── database/                  # seed.ts (first admin)
├── app.module.ts              # Root module + env-driven TypeORM factory
└── main.ts                    # Bootstrap (CORS, port)
```

---

## 🌐 API Endpoints

### 🔓 Public (no authentication)

```http
POST /auth/register       # Register (always role=user)
POST /auth/login          # Login → { access_token, user }
```

### 🔒 Protected (any authenticated user)

```http
GET  /auth/me                                   # Current user
GET  /users/me                                  # Current user (alias)
GET  /users/:id                                 # Own id only for role=user
PATCH /users/:id                                # Own id for role=user (role/isActive stripped server-side)
GET  /departments                               # List (paginated)
GET  /departments/employee-count                # List with employee counts
GET  /departments/:id                           # Department detail
GET  /employees                                 # List (paginated; filter departmentId, isActive)
GET  /employees/:id                             # Employee detail
GET  /employees/:id/department                  # Employee with department relation
GET  /employees/department/:departmentId        # Employees of a department (paginated)
GET  /time-entries                              # List (paginated; filter employeeId, date, status)
GET  /time-entries/:id
GET  /time-entries/employee/:employeeId         # Entries of one employee (paginated)
GET  /time-entries/date-range?startDate&endDate # Entries in a range (both params required)
```

### 👮 Admin only

```http
# Users
POST    /users
DELETE  /users/:id

# Departments
POST    /departments
PATCH   /departments/:id
DELETE  /departments/:id                # 409 when employees are still assigned

# Employees
POST    /employees
PATCH   /employees/:id
DELETE  /employees/:id                  # 204 — soft delete (deletedAt stamped; time entries preserved)

# Statistics
GET     /employees/stats/overview       # { total, active, inactive, byDepartment[] }
GET     /time-entries/stats/overview    # { total, byStatus[] }

# Time entries
POST    /time-entries
PUT     /time-entries/:id
DELETE  /time-entries/:id
DELETE  /time-entries/bulk              # body { ids: [] } → { deleted, failed, errors[] }
GET     /time-entries/export/template   # .xlsx template download
POST    /time-entries/import/excel      # multipart file — all-or-nothing import
```

---

## ⏱️ Time Entries & Excel Import

Each entry covers one employee and one calendar day (`(employeeId, date)` is unique — duplicates return 409). `status` is **derived** by the service on every create/update and cannot be set by clients:

| Status | Meaning |
| ------ | ------- |
| `COMPLETE` | `clockIn` and `clockOut` present and out > in |
| `INCOMPLETE` | `clockIn` or `clockOut` missing |
| `INVALID` | both present but out ≤ in (or unparseable) |

### Import workflow

1. `GET /time-entries/export/template` → download the `.xlsx` template (columns: Employee ID, Date, Clock In, Clock Out, plus one sample row).
2. Fill rows (dates accept `YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD-MM-YYYY`; times accept `HH:mm` or `HH:mm:ss`; headers accept aliases like `Check In`/`clock_in`).
3. `POST /time-entries/import/excel` with multipart field `file`.
4. Import is **all-or-nothing**: any invalid row (bad data, unknown employee, duplicate) rejects the entire batch with 400 and a per-row error list — nothing is partially imported.
5. Limits from env: `MAX_FILE_SIZE` (default 10 MB) and `ALLOWED_MIME_TYPES` (extension fallback accepted).

---

## 📄 Pagination

All list endpoints accept `page`, `limit`, `sortBy`, `search`, and `filter.<column>` (per-endpoint allowlists). Response envelope:

```json
{
  "data": [ /* rows */ ],
  "meta": { "currentPage": 1, "itemCount": 10, "itemsPerPage": 10, "totalItems": 42, "totalPages": 5, "sortBy": [[]], "search": "", "filters": {} },
  "links": { "first": "...", "previous": "...", "next": "...", "last": "..." }
}
```

Per-endpoint limits: users/employees/departments default **10**, max **100**; time-entries default **20**, max **200**.

### Filter examples

```bash
GET /employees?filter.departmentId=1&filter.isActive=true&sortBy=firstName:ASC
GET /time-entries?filter.employeeId=1&filter.status=INVALID&filter.date.gte=2026-01-01
```

---

## 💾 Database

`DB_TYPE` selects the driver at bootstrap (single TypeORM factory in `app.module.ts`) — no code edits or manual config swapping:

| `DB_TYPE` | Extra required vars | Notes |
| --------- | ------------------- | ----- |
| `sqlite` | `DB_DATABASE` | dev default; `DB_SYNCHRONIZE=true` allowed in development/test |
| `mysql` / `mariadb` | `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | production |
| `postgres` | same as above, or `DATABASE_URL` | production; managed providers also need `DB_SSL=true` |

### Cloud deployment (free tier)

Recommended layout: **frontend on Vercel**, **API on Render** (free web service), **database on Neon** (free Postgres).

1. **Database** — create a Neon project and copy the *pooled* connection string (`...neon.tech/dbname?sslmode=require`).
2. **Schema + first admin** — the schema lives in `src/database/migrations/`
   and Render applies it automatically (`npm run migration:run` before boot).
   To apply it manually once, from this repo pointed at Neon:
   ```bash
   DATABASE_URL="postgres://…" DB_TYPE=postgres DB_SSL=true npm run migration:run
   DATABASE_URL="postgres://…" DB_TYPE=postgres DB_SSL=true ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed
   ```
   Future schema changes: edit the entities, then
   `npm run migration:generate -- src/database/migrations/<Name>` and commit
   the generated file; `migration:run` applies it on the next deploy. Run
   `npm run migration:revert` to undo the last one locally.
3. **API on Render** — `render.yaml` in this repo is a Blueprint: Render dashboard → *New + → Blueprint* → pick the repo → paste `DATABASE_URL` and `CORS_ORIGIN` (the exact Vercel URL of the frontend, no trailing slash) when prompted → Apply. A `GET /` health endpoint is provided for Render's checks.
4. **Frontend on Vercel** — deploy `hr-frontend` with `VITE_API_BASE_URL=https://<render-service>.onrender.com`.

Render's free plan sleeps after ~15 minutes of inactivity; the first request then takes ~30–60 s while the service wakes up.

### Schema

All four tables are **soft-deleted**: `DELETE` endpoints stamp a `deletedAt` timestamp and never destroy rows. Soft-deleted rows are excluded from all reads and statistics automatically.

- **users**: id, email (unique), password (bcrypt hash, never serialized), name?, isActive, role (`admin`|`user`), createdAt, updatedAt, deletedAt
- **departments**: id, name (unique, ≤100), description?, createdAt, updatedAt, deletedAt
- **employees**: id, firstName, lastName, email? (unique), phone? (Algerian format), hireDate?, terminationDate? (entity field — not yet exposed via DTOs), departmentId? (FK), isActive, createdAt, updatedAt, deletedAt
- **time_entries**: id, employeeId (FK → employees, CASCADE on hard deletes only), date, clockIn, clockOut?, status (`COMPLETE`|`INCOMPLETE`|`INVALID`), createdAt, updatedAt, deletedAt — indexed on (employeeId, date); duplicates rejected with 409 while a live row exists; deleting an entry frees the slot

Deleting an employee soft-deletes only the employee — their time entries remain in the database (data no longer lost on offboarding).

---

## 🔐 Roles & Permissions

| Role    | Description                                  |
| ------- | -------------------------------------------- |
| `admin` | Full access incl. all writes and Excel tools |
| `user`  | Own profile + read-only access to employees, departments and time entries |

| Endpoint group                        | Admin | User           | Anonymous        |
| ------------------------------------- | ----- | -------------- | ---------------- |
| POST /auth/register, /auth/login      | ✅    | ✅             | ✅               |
| GET /auth/me, /users/me               | ✅    | ✅             | ❌               |
| GET /users, POST /users, DELETE /users| ✅    | ❌             | ❌               |
| GET/PATCH /users/:id                  | ✅    | own id only    | ❌               |
| Department writes                     | ✅    | ❌             | ❌               |
| Employee writes incl. Excel import    | ✅    | ❌             | ❌               |
| Time-entry writes                     | ✅    | ❌             | ❌               |
| Directory/statistics reads            | ✅    | ✅ (read-only) | ❌               |

"role=USER read-all" behavior is intentional for directory viewing (see Roadmap note on self-scoping).

---

## 🚧 Roadmap

- [ ] Password reset / forgot-password flow (no endpoint today)
- [ ] Restore endpoints for soft-deleted records

- [ ] Self-scoping of directory reads for the `user` role (or explicit confirmation of read-all as intended)
- [ ] Rate limiting on /auth/login and /auth/register
- [ ] Refresh-token / token revocation flow
- [ ] terminationDate exposed in employee DTOs (offboarding workflow)
- [ ] Bulk employee import (match time-entry import ergonomics)
- [ ] Migration infrastructure (schema currently relies on synchronize in development)
- [ ] Docker support

---

## 🐛 Known Issues

- Soft deletes preserve history: deleting a user reserves their email and deleting a department reserves its name (unique constraints ignore "deleted" status) — neither can be re-created until a restore feature exists
- Date parameters in queries must be plain `YYYY-MM-DD` strings — Date-object bindings don't match stored values
- `GET /employees/:id` does not include the `department` relation by default — use `GET /employees/:id/department`
- Cross-DB caveats: SQLite (dev) has limited query capabilities compared with MySQL/Postgres

---

Made with ❤️ using NestJS
