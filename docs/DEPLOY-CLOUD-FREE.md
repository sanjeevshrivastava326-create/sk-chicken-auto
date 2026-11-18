# Free cloud deployment (Oracle Cloud Always Free)

> **Just need to show a demo?** Run `npm run demo:share` on the development Mac. It loads fresh demo data, starts the app and prints a public `https://…trycloudflare.com` link that works on any phone while the command runs (no account, no card). WhatsApp and payments are simulated in that mode. Ctrl+C stops it.

This runs SK Chicken on a cloud server that stays on all the time, not on anyone's laptop. Oracle Cloud's **Always Free** tier gives an ARM server with up to 4 CPUs and 24 GB RAM at no cost, permanently. That is plenty for the app, its PostgreSQL database and PDF bills.

- **What you pay:** nothing. Oracle asks for a debit or credit card at sign-up only to verify identity; Always Free resources are not charged. Stay on the free shapes below.
- **Web address:** free, with HTTPS. `sslip.io` turns the server's IP into a name (for example `140-238-1-2.sslip.io`) with no sign-up. You can switch to the client's own domain later.
- **What runs on the server:**
  - the app as a system service (starts on boot, restarts on a crash);
  - PostgreSQL in Docker;
  - Caddy for HTTPS;
  - the WhatsApp/payment worker every 3 minutes;
  - a daily database backup.

Time needed: about 45 minutes the first time.

## 1. Create the Oracle account

1. Go to https://signup.cloud.oracle.com and sign up for **Free Tier**.
2. **Home region:** choose **India West (Mumbai)** or **India South (Hyderabad)**. It cannot be changed later.
3. Enter the card for verification and finish the sign-up.

## 2. Create the server

1. In the Oracle console: **Compute → Instances → Create instance**.
2. **Name:** `sk-chicken`.
3. **Image:** click Change image → **Ubuntu** → **Canonical Ubuntu 24.04**.
4. **Shape:** click Change shape → **Ampere** → `VM.Standard.A1.Flex`. Set 2 OCPUs and 12 GB memory, which is inside the free limit.
5. **Networking:** keep the defaults and make sure **Assign a public IPv4 address** is on.
6. **SSH keys:** choose **Generate a key pair for me** and **download the private key**. Keep it safe; it is the only way into the server.
7. Click **Create**. When it shows Running, copy the **Public IP address**.

If Oracle says **"Out of capacity"**, try another availability domain in the same screen, or try again later. This is common for free ARM servers and usually clears within hours.

## 3. Open the web ports

1. Open the instance, then click its **Subnet**, then the **Default Security List**.
2. Click **Add Ingress Rules** and add two rules:
   - Source CIDR `0.0.0.0/0`, IP Protocol TCP, Destination port `80`
   - Source CIDR `0.0.0.0/0`, IP Protocol TCP, Destination port `443`

## 4. Install SK Chicken

On your own computer, connect to the server (use the key file you downloaded and your server's IP):

```sh
chmod 600 ~/Downloads/ssh-key-*.key
ssh -i ~/Downloads/ssh-key-*.key ubuntu@<PUBLIC_IP>
```

On the server, let it read the private GitHub repository with a read-only deploy key:

```sh
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
cat ~/.ssh/id_ed25519.pub
```

Copy the line it prints. Then on GitHub: repository → **Settings → Deploy keys → Add deploy key**, paste it, and leave "Allow write access" **off**.

Then clone the code and run the setup script. Your address is the IP with dashes plus `.sslip.io`, for example `140-238-1-2.sslip.io`:

```sh
git clone git@github.com:sanjeevshrivastava326-create/sk-chicken-auto.git
cd sk-chicken-auto
bash deploy/server/setup.sh <IP-with-dashes>.sslip.io
```

It installs everything, creates the database with fresh secrets, builds the app and starts it. It takes 10–20 minutes. Open `https://<your address>` when it finishes.

## 5. Create the logins

Create one login per person, with a password of 12 or more characters. Run this once per person on the server, inside `sk-chicken-auto`:

```sh
NEW_USER_NAME="Owner name" NEW_USER_EMAIL=owner@example.com NEW_USER_ROLE=OWNER NEW_USER_PASSWORD='a-long-password' npm run user:create
```

Roles: `OWNER`, `SALES`, `DRIVER`, `ACCOUNTANT`. The database starts empty, with no demo data.

## 6. Connect WhatsApp, payments and Ask AI

Edit the settings on the server with `nano .env` and fill in the same values as on the development machine:

- WhatsApp: `WHATSAPP_PROVIDER=meta`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`
- Ask AI: `GEMINI_API_KEY`
- Razorpay: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

Save, then run `sudo systemctl restart skchicken`.

Then point the webhooks at the server:

- **Meta:** `https://<your address>/api/webhooks/whatsapp`, with the server's `WHATSAPP_VERIFY_TOKEN`.
- **Razorpay:** `https://<your address>/api/webhooks/razorpay`, with `RAZORPAY_WEBHOOK_SECRET`.

Live WhatsApp sending and live payments stay off until the owner approves them in writing (`WHATSAPP_LIVE_APPROVED`, `PAYMENT_LIVE_APPROVED`).

## 7. Everyday running

- **Phones:** open the address in Chrome or Safari, then **Add to Home screen**.
- **Logs:** `journalctl -u skchicken -f`
- **Restart:** `sudo systemctl restart skchicken`
- **Install an update** after new code is pushed to GitHub: `bash deploy/server/update.sh`. It backs up first, then pulls, migrates, builds and restarts.

## 8. Backups

- **On the server:** a backup is written every night (after 01:00 IST) to `.local/backups/`, keeping 14. Make one now with `npm run db:backup`.
- **Off the server:** copy backups at least weekly. From your own computer:

```sh
scp -i ~/Downloads/ssh-key-*.key 'ubuntu@<PUBLIC_IP>:sk-chicken-auto/.local/backups/*.dump' ~/sk-chicken-backups/
```

- **Restore test:** see "Backups" in [PRODUCTION-FREE.md](PRODUCTION-FREE.md). The same commands work on the server.

## If Oracle is not an option

- **Without a card,** there is no reliable free server for this app. Free web hosts such as Render or Koyeb sleep when idle (WhatsApp and payment webhooks then fail) and have too little memory for PDF bills.
- **A small paid VPS** (2 GB RAM or more, Ubuntu 24.04) costs a few hundred rupees a month. Steps 4–8 work there unchanged.

## Not yet verified

`deploy/server/setup.sh` has been checked for syntax and uses the same commands the project already uses locally (Docker database, `db:bootstrap`, `npm run production`). It has not yet been run on an Oracle server. Watch its output on the first run, and report any step that fails.
