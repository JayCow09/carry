# Carry tee lookup (Cloudflare Worker)

Carry can fill in each course's tees (rating, slope, yards, par) from GolfCourseAPI.
The API key has to stay off Carry's public site, so this small Worker sits in between.
It keeps every course it looks up, so each course costs a request only the first time.

Both accounts are free. Setup takes about 15 minutes.

## 1. Get a GolfCourseAPI key

1. Go to golfcourseapi.com and sign up with your email on the Free plan (35 requests a day).
2. Copy your API key. Don't put it anywhere else.

## 2. Make the Worker on Cloudflare

1. Sign up at cloudflare.com (the free plan is enough).
2. In the dashboard, open **Workers & Pages**, then **Create**, then **Create Worker**.
3. Name it `carry-tees` and tap **Deploy**.
4. Tap **Edit code**, delete what's there, paste all of `worker.js` from this folder, then tap **Deploy**.

## 3. Give it somewhere to keep courses

1. In the dashboard, open **Storage & Databases**, then **KV**, then **Create** (or **Create namespace**).
2. Name it `carry-tees` and create it.
3. Go back to the `carry-tees` Worker, then **Settings**, then **Bindings**, then **Add**, then **KV namespace**.
4. Set **Variable name** to `TEES` and pick the `carry-tees` namespace. Save.

## 4. Add the key as a secret

1. In the Worker's **Settings**, open **Variables and Secrets**, then **Add**.
2. Set **Type** to **Secret**, **Variable name** to `GCA_KEY`, and paste your GolfCourseAPI key as the value.
3. Save and deploy.

If you're ever on a paid GolfCourseAPI plan, you can also add a plain variable named `DAILY_LIMIT`
with a higher number. Without it, the Worker stops at 30 lookups a day, under the free plan's 35.

## 5. Send the address

On the Worker's page, copy its address. It looks like `https://carry-tees.<your-name>.workers.dev`.
Send it over, and it goes into Carry's `TEE_API` setting.

## What it allows

- Only Carry's own site (`https://jaycow09.github.io`) can use it. Other sites are refused.
- Only two requests: `/search?q=<course name>` and `/course/<id>`.
- Searches are kept for 30 days and courses for 90, so repeat lookups are free.
- Past the daily limit it answers "try tomorrow" instead of asking GolfCourseAPI.

## Checking it

- **Updating it:** open the Worker, tap **Edit code**, delete everything, paste the new `worker.js`, then tap **Deploy**. The binding and the secret stay.
- **Seeing requests:** open the Worker, then **Observability**, then **Live** (or **Logs**), and keep the page open while you use Find tees online in Carry. Each request shows a line such as `/search 200` or `/courses/<id> 200` (what GolfCourseAPI answered), or `from cache`. If nothing shows, Carry didn't reach the Worker. The **Metrics** tab can take a while to fill in.
- **The address Carry uses** is in Carry under Settings > About > Tee lookup.
