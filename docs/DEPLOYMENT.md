# Deployment Pipeline Guide

## Architecture

| Component | Folder | Host | Project / URL |
| --- | --- | --- | --- |
| User Service Portal | `frontend/` | Vercel | `shanta` (`https://shanta-sira.vercel.app`) |
| Admin Control Center | `admin-frontend/` | Vercel | `shanta-admin` (`https://shanta-admin.vercel.app`) |
| Go (Gin) API | `backend/` | Render / Railway / Fly.io (`backend/Dockerfile` + `render.yaml`) | Set as `VITE_API_BASE_URL` on Vercel |
| Database | MongoDB | MongoDB Atlas | Set as `MONGO_URI` on backend host |

## 1. Create a GitHub Repository for `D:\Shanta`

`D:\Shanta` is not currently its own Git repo (its parent `D:\` belongs to another repo). Initialize Git **inside `D:\Shanta`**, not `D:\`:

```powershell
cd D:\Shanta
git init -b main
git add .
git status   # verify no .env, uploads, or backups are staged
git commit -m "feat: initial Shanta production setup and CI/CD pipeline"
```

Create an empty repository under **`amertii9`** (e.g., `https://github.com/amertii9/shanta`), then push using a **Personal Access Token**, SSH key, or GitHub CLI browser login (`gh auth login`)—GitHub does not accept account passwords for Git pushes:

```powershell
git remote add origin https://github.com/amertii9/shanta.git
git push -u origin main
```

## 2. Add GitHub Actions Secrets

Go to **GitHub repo → Settings → Secrets and variables → Actions → New repository secret**:

| Secret Name | Value |
| --- | --- |
| `VERCEL_TOKEN` | Create a token at https://vercel.com/account/tokens |
| `VERCEL_ORG_ID` | `team_iDwcXJtJ2BcxwjcfhLXImX0j` |
| `VERCEL_PROJECT_ID_FRONTEND` | `prj_wUnFuXJowuPHW7ZuINPzIkw1ieYC` |
| `VERCEL_PROJECT_ID_ADMIN` | `prj_UWqhKnSrvPgeEd4XMOo35YaC9mpI` |

Once added, every push to `main` automatically runs:
1. `backend-ci`: MongoDB 7 service + `go vet`, `go test ./...`, and `go build`
2. `frontend-ci` & `admin-frontend-ci`: TypeScript check + Vite production build
3. `deploy-frontend` & `deploy-admin`: Production deploys to Vercel (`shanta` and `shanta-admin`)

Until those secrets are added, CI runs cleanly and skips the Vercel deploy jobs with a notice.

## 3. Deploy the Go Backend (Render Blueprint)

1. Provision a free **MongoDB Atlas** cluster and copy the `mongodb+srv://...` connection string.
2. In [Render](https://dashboard.render.com/), choose **New → Blueprint** and select `amertii9/shanta`. Render automatically reads `render.yaml` and `backend/Dockerfile`.
3. Fill in the prompted secrets: `MONGO_URI`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
4. Confirm `ALLOWED_ORIGINS` includes your exact Vercel frontend URL(s) (comma-separated, no trailing slash).
5. Note that Render's free tier has an ephemeral filesystem for `./uploads` and `./backups`; attach a persistent disk or migrate uploads/backups to object storage (e.g., S3 / Cloudflare R2) before relying on them in production.

## 4. Connect Vercel Frontends to the Backend

In both Vercel projects (`shanta` and `shanta-admin`), go to **Settings → Environment Variables** and add:

- `VITE_API_BASE_URL` = your deployed backend URL (e.g., `https://shanta-backend.onrender.com`, no trailing slash)

Then trigger a redeploy by pushing to `main` or re-running the GitHub Actions workflow.
