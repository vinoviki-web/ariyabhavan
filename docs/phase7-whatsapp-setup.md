# Phase 7 — Connecting real WhatsApp and email

The code is ready. These steps need your own accounts, so only you (or the restaurant) can do them.
All keys and passwords go **only in the `.env` file on this Mac**. That file is never committed to git.
**Never paste them into chat, email or screenshots.** If one leaks, create a new one and delete the old one.

Meta changes its screens from time to time, so a button may have moved or been renamed slightly.

---

## A. Real email for password resets (Gmail, free)

1. Use a Gmail account for the restaurant, for example a new one just for this system.
2. Turn on **2-Step Verification**: Google Account → Security.
3. Create an **App password**: Google Account → Security → App passwords. Name it "Arya Bhavan Queue".
   Google shows a 16-letter password once. Copy it.
4. Add these lines to `.env`:
   ```
   MAIL_MODE=smtp
   SMTP_USER=the-gmail-address@gmail.com
   SMTP_PASS=the 16-letter app password
   MAIL_FROM=Arya Bhavan Queue <the-gmail-address@gmail.com>
   ```
5. Restart the server. Go to **Admin → Restaurant → Connections → Send a test email** and check the inbox.

Gmail allows a few hundred emails a day, which is far more than password resets need.

---

## B. WhatsApp testing with Meta's free test number

Meta gives every developer a free test number. It can message up to 5 phone numbers that you add.

**Testing with your own WhatsApp:** add your personal number as a *recipient* (step 3). The bot then
talks to your own WhatsApp from Meta's test number. Do **not** register your personal number as the
bot's number: a number used by the API cannot also stay on the normal WhatsApp app, so you would lose
your chats. Later you only swap in the restaurant's number (part D).

> **Pilot on this Mac (Phase 8):** put the settings in **`.env.pilot`** (not `.env`). Skip step 6:
> your Tailscale address is permanent, so the webhook in step 8 is
> `https://<your-address>.ts.net/api/whatsapp/webhook`. After editing, run `npm run pilot -- restart`.

1. Go to **developers.facebook.com**, sign in with a Facebook account, then **My Apps → Create app**.
   Choose the WhatsApp / "Connect with customers through WhatsApp" use case, or a **Business** app.
2. Open **WhatsApp → API Setup**. You will see:
   - a **test phone number** and its **Phone number ID**: copy the ID;
   - a **temporary access token**, valid for 24 hours: copy it.
3. In the **To** field, choose **Manage phone number list**. Add your own mobile and up to 4 others
   (for example staff phones), then confirm each one with the code WhatsApp sends.
4. Go to **App settings → Basic → App secret** and click Show. Copy it.
5. Choose a secret **verify word** of your own, for example `arya-webhook-2026`.
6. Give your Mac a temporary public address so Meta can reach it:
   ```bash
   brew install cloudflared
   ```
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   It prints an address like `https://something-random.trycloudflare.com`. The address changes
   every time you run it.
7. Add these lines to `.env`, then restart the server (`npm run dev:server`):
   ```
   WHATSAPP_MODE=meta
   META_ACCESS_TOKEN=the token from step 2
   META_PHONE_NUMBER_ID=the phone number ID from step 2
   META_APP_SECRET=the app secret from step 4
   META_VERIFY_TOKEN=your verify word from step 5
   ```
8. In the Meta app, open **WhatsApp → Configuration → Webhook → Edit**:
   - **Callback URL**: `https://something-random.trycloudflare.com/api/whatsapp/webhook`
   - **Verify token**: your verify word
   - Click **Verify and save**, then **subscribe** to the **messages** field.
9. Test it:
   - **Admin → Restaurant → Connections → Send a test WhatsApp** to your number. Meta's
     "hello_world" message should arrive.
   - From your phone, send **Hi** to the test number. The bot should ask for your language.
     Then try REGISTER, STATUS and CANCEL, and confirm a table on the host screen.

The temporary token stops working after 24 hours. For longer testing, create a permanent token:
**Business settings → Users → System users → Add**, then **Generate token** with the
`whatsapp_business_messaging` and `whatsapp_business_management` permissions.

---

### Test mode: nobody else gets messages

On real WhatsApp the system starts in **test mode**: automatic messages go **only** to the numbers listed
in **Admin → WhatsApp → Who gets automatic messages**. Messages to anyone else are held, and the message
log shows "held: test mode". Add your own number there and click **Save**.

Switch to **Live: all customers** only when all three are true:
- the restaurant's own number is connected (part D);
- the templates are approved;
- staff ask every walk-in before choosing "Yes" for WhatsApp updates.

Every switch is recorded in the audit log.

### Testing the 4 messages with your own phone

First, **open the host screen** (the main dashboard page) in another tab or on a tablet, and leave it
open. With no host screen open for 3 minutes, the bot answers "Join the queue" with "please register
with our staff at the entrance" (the internet-outage rule, Q66). The Admin pages don't count as a host
screen.

Open **Admin → WhatsApp**:
- **WhatsApp registration** should say **Open**. If it says **Paused**, open the host screen.
- **Connection** should say **Connected**, sending from Meta's test number.
- The **message log** shows every message with its result: sent, delivered, read, failed, or held.
  If the internet drops, a message shows "failed: trying again at …". It is tried again after 30 s, then
  1, 2, 5 and 10 minutes, so it survives an outage of up to about 18 minutes. A message that no longer
  fits (for example "table ready" after the customer is already seated) shows "not sent: out of date".
  A refusal from Meta that cannot change, such as a number not on the test recipient list, is not retried.

**If Meta's Test button reaches the app but real messages from your phone don't** (they appear only
under **Check test webhooks** in Meta), your WhatsApp Business Account isn't subscribed to your app.
Subscribe it once, with the account ID from **API Setup**:
```bash
curl -X POST "https://graph.facebook.com/v25.0/<WhatsApp Business Account ID>/subscribed_apps" \
  -H "Authorization: Bearer <your access token>"
```
It answers `{"success":true}`. Do the same for the restaurant's own account in part D.

| What to test | How |
|---|---|
| 1. Booking confirmation | From your phone, send **Hi** to the test number → choose a language → **Join the queue** → answer the questions. You get your token number and queue position. |
| 2. Queue position / status | Before step 1, add 5–6 walk-ins on the host screen (made-up numbers; they are held by test mode). Then give them tables one by one: you get updates when you are **5th**, **3rd** and **next**. You can also choose **My status** in the WhatsApp menu at any time. |
| 3. Table allocation | On the host screen, **Confirm** the suggestion for your token. You get "your table is ready", with the table number. |
| 4. Cancellation | In WhatsApp choose **Cancel my token**, or cancel your token on the host screen. You get a cancellation message. |

These 4 work as normal chat replies, because you wrote to the bot first, so **no template approval is
needed** for this test. Templates (part C) are only needed for walk-ins and for messages more than 24 hours
after the customer last wrote. To test those, add a walk-in with **your** number and choose
**Yes, English**. Once `arya_token_registered` is approved, you receive it.

To see template approval status in Admin, add the **WhatsApp Business Account ID** (shown on the
**API Setup** page) to the settings file:
```
META_BUSINESS_ACCOUNT_ID=the number from API Setup
```

### Keeping the keys safe

- The access token and app secret live **only** in `.env.pilot` on this Mac. Only your Mac user can read
  it; `npm run pilot -- status` warns if that changes. They are never shown in the dashboard, logs or chat.
- The **temporary token expires after 24 hours**. When it does, Admin → WhatsApp says "the access token has
  expired". For longer testing, create a **permanent token** with a System User (end of part B).
- If a token or the app secret is ever exposed: create a new one in Meta, delete the old one, update
  `.env.pilot`, and run `npm run pilot -- restart`.
- Webhook calls are accepted only when Meta's signature matches your app secret.

## C. Message templates (needed for walk-ins and the emergency notice)

WhatsApp only lets the restaurant message someone who has not written to it in the last 24 hours using
**approved templates**. For example: a walk-in who said "yes" to updates, or the emergency notice.
Create these 4 templates in **WhatsApp Manager → Message templates → Create template**:
- Category: **Utility**
- Name: exactly as below
- Languages: **English** (code `en`) and **Tamil** (code `ta`)

When Meta asks for sample values, use the examples given. Approval usually takes minutes, and at most
24 hours.

### `arya_token_registered`
Samples: {{1}} = 12, {{2}} = 4, {{3}} = 3
- **English:** Welcome to Nagerkovil Arya Bhavan. Your token number is {{1}} for {{2}} people. You are number {{3}} in the queue. We will message you here when your table is ready.
- **Tamil:** நாகர்கோவில் ஆர்யா பவனுக்கு வரவேற்கிறோம். {{2}} பேருக்கான உங்கள் டோக்கன் எண் {{1}}. வரிசையில் உங்கள் இடம் {{3}}. உங்கள் மேஜை தயாரானதும் இங்கே செய்தி அனுப்புவோம்.

### `arya_table_ready`
Samples: {{1}} = 12, {{2}} = Table 5
- **English:** Token {{1}}: your table is ready — {{2}}. Please come to the entrance and show this message.
- **Tamil:** டோக்கன் {{1}}: உங்கள் மேஜை தயார் — {{2}}. நுழைவாயிலுக்கு வந்து இந்தச் செய்தியைக் காட்டவும்.

### `arya_token_cancelled`
Samples: {{1}} = 12
- **English:** Your token {{1}} at Nagerkovil Arya Bhavan has been cancelled. Hope to see you soon!
- **Tamil:** நாகர்கோவில் ஆர்யா பவனில் உங்கள் டோக்கன் {{1}} ரத்து செய்யப்பட்டது. விரைவில் உங்களைச் சந்திப்போம்!

### `arya_emergency_closure`
Samples: {{1}} = 12, {{2}} = Waiting
- **English:** Important: Nagerkovil Arya Bhavan is closed because of an emergency. Your token {{1}} ({{2}}) is kept. Please speak to our staff at the entrance for help.
- **Tamil:** முக்கிய அறிவிப்பு: அவசர நிலை காரணமாக நாகர்கோவில் ஆர்யா பவன் தற்போது மூடப்பட்டுள்ளது. உங்கள் டோக்கன் {{1}} ({{2}}) பாதுகாக்கப்பட்டுள்ளது. உதவிக்கு நுழைவாயிலில் எங்கள் ஊழியரிடம் பேசவும்.

These texts must match `server/src/whatsapp/templates.ts` exactly. Have a native speaker check the Tamil
before submitting. If Meta asks for a change, change both places.

---

## D. Going live with the restaurant's own number (the restaurant does this)

1. A **Meta Business account in the restaurant's name**, owned by the restaurant.
2. **Business verification:** Meta asks for business documents, such as the GST registration.
3. A **phone number for the bot**: a new SIM, or a number not already on the WhatsApp app. Moving a
   number off the app is possible, but its chat history is lost.
4. **Display name:** "Nagerkovil Arya Bhavan". Meta reviews it.
5. A **payment method** on the WhatsApp account. The first 1,000 service messages a month are free;
   after that, about ₹0.115 per message.
6. A **permanent access token** from a system user (see the end of B).
7. A **permanent public address** for the webhook. The tunnel from B is only for testing; the real
   server comes in the pilot phase.
8. Re-create the 4 templates from C on the restaurant's account.

Then set `META_PHONE_NUMBER_ID` and `META_ACCESS_TOKEN` in `.env` to the restaurant's values and restart.
