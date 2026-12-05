# Five Star — Next.js + Supabase (Vercel deploy)

Ye WordPress theme + plugin ka custom-coded Next.js version hai. Website ka design, panels, POS, order flow sab pehle jaisa hi hai (same HTML/CSS/JS), sirf backend ab Next.js (Vercel) + Supabase hai.

## Deploy ke steps

### 1. Supabase
1. https://supabase.com par naya project banao.
2. **SQL Editor** kholo, `supabase/schema.sql` ka poora content paste karke **Run** karo (tables + `uploads` storage bucket ban jayega).
3. **Project Settings → API** se copy karo: **Project URL** aur **service_role key** (secret rakho, kisi ko mat do).

### 2. GitHub
Is folder ko ek (private) GitHub repo mein push kar do.

### 3. Vercel
1. https://vercel.com → **Add New → Project** → apni repo import karo (Framework: Next.js khud detect hoga).
2. **Environment Variables** mein ye daalo (`.env.example` dekho):
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_BUCKET` = `uploads`
   - `FSW_SESSION_SECRET` = koi lambi random string
   - `FSW_ADMIN_USERNAME`, `FSW_ADMIN_PASSWORD`, `FSW_ADMIN_RECOVERY_CODE`
   - `FSW_STAFF_USERNAME`, `FSW_STAFF_PASSWORD`, `FSW_STAFF_RECOVERY_CODE`
3. **Deploy** dabao. Custom domain: Vercel → Settings → Domains.

Pehli request par menu/deals/settings `data/store.js` se aur admin/staff users env values se database mein ban jate hain. (Env na do to defaults: admin / `Admin@FiveStar2026!`, shop / `Staff@FiveStar2026!` — **pehle login par badal do**.) Env sirf pehli baar seed ke liye hain; baad mein password panel se badlo.

## Links
- Website: `/`
- Admin panel: `/fivestar-kashmiri-secure`
- Staff orders panel: `/staff-fivestar-kashmir-secure`
- POS: panels ke andar se khulta hai (login ke baad)

Har baar panel kholne par password dobara poocha jata hai (purane WordPress jaisa).

## Purana WordPress data lana
WordPress Admin → Backup & Restore se JSON backup download karo, phir naye site ke Admin panel mein **Restore** karo. Products, deals, orders, settings, POS settings aur QR sab aa jate hain. (Login passwords backup mein nahi hote.)

## Zaroori baatein
- Vercel par ek request ki limit ~4.5 MB hai. Bari image/video upload khud chhote tukron mein hoti hai, is liye chalti hai. Supabase free plan mein **ek file ki limit 50 MB** hai — us se bari video upload nahi hogi (Supabase Settings → Storage mein limit barha sakte ho, ya video compress karo).
- Uploaded files Supabase Storage (`uploads` bucket) mein jati hain.
- Sab data/secret keys sirf server par hain; browser ko sirf site ka HTML aur API milti hai.
- Local test (bina Supabase): `npm install`, `npm test` (logic tests). Local run: `FSW_DB=file npm run dev` (data `.data/db.json` mein).
- Abhi Web Push (admin panel band ho tab bhi notification) implement nahi hai — alert sound/notification tab tak chalte hain jab panel khula ho.

## Folder
- `app/` — Next.js routes (site, panels, `/api/*`)
- `lib/api.js` — saari API (WordPress plugin ka port), `lib/db/` — Supabase + test database
- `lib/pages.js` — original pages (generated: `tools/build_pages.py`)
- `public/assets/` — CSS/JS/images/POS app
- `supabase/schema.sql` — database tables

## Agar "Database error" aaye
- `Could not find the table…` → Supabase SQL Editor mein `supabase/schema.sql` poori Run karo.
- `Invalid API key` → `SUPABASE_SERVICE_ROLE_KEY` mein **service_role** key daalo (anon nahi).
- `fetch failed / Invalid URL` → `SUPABASE_URL` = `https://xxxx.supabase.co`.
- Env variables badalne ke baad Vercel mein **Redeploy** zaroor karo.
- Menu pehli API request par khud bhar jata hai; check: `https://tumhari-site/api/ping` mein `products` count 0 se zyada hona chahiye.

## Local chalana (Vercel ke bina)
```
npm install
npm run dev
```
Supabase env na ho to local par data khud `.data/db.json` file mein save hota hai (menu pehli baar khud bhar jata hai), isliye site `http://localhost:3000` par seedha chal jati hai. Admin: `admin` / `Admin@FiveStar2026!`, Staff: `shop` / `Staff@FiveStar2026!`. Vercel par Supabase env zaroori hain.

## Deploy check (sabse pehle ye karo)
Deploy ke baad browser mein `https://tumhari-site/api/diag` kholo. Ye batata hai ke env variables set hain ya nahi aur Supabase ki har table theek hai ya nahi (secret values nahi dikhata). `problem` ya `ERROR:` likha ho to wahi theek karna hai. Sab `ok` / numbers hon to site chalegi.

## "permission denied for table ..." error
Supabase SQL Editor mein ye chalao (ya naya `schema.sql` dobara Run karo, ye dobara chalane par safe hai):
```
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
```
Aur check karo ke Vercel mein `SUPABASE_SERVICE_ROLE_KEY` mein **service_role** key hai, anon/publishable key nahi. Phir Redeploy karo.
