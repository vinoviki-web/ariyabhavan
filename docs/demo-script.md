# Demo script: showing the queue system to the restaurant (print this)

About **15 minutes**, plus questions. You need two screens side by side, so the owner can watch both:
- **Host screen** on a tablet or laptop: what staff at the entrance use.
- **Your phone** with WhatsApp: what a customer sees.

The bot runs on Meta's free **test number**, so the chat on your phone shows a test number, not the
restaurant's. Say so up front: "Once you agree, this becomes your own WhatsApp number, with your name."

---

## The day before
- [ ] `npm run pilot -- status`: health OK, WhatsApp **real (Meta)**.
- [ ] Take a backup: `npm run pilot -- backup`. You will restore it after the demo.
- [ ] **Admin → End of day**: no tokens left active.
- [ ] **Admin → Restaurant**: open, opening hours correct, **Table sharing on**.
- [ ] **Admin → WhatsApp**: your number is on the test list. **Connection** says Connected.
- [ ] Charge the tablet and your phone. Print a **paper token sheet** (Paper tokens → Print paper sheet).
- [ ] Do the whole script once on your own.

## 10 minutes before
- [ ] Open the **host screen** on the tablet and leave it open. **Admin → WhatsApp → WhatsApp registration**
      must say **Open**. (With no host screen open for 3 minutes, WhatsApp stops giving tokens.)
- [ ] Your number has **no active token**.
- [ ] Send **Hi** to the bot once, so you know messages are flowing.
- [ ] Mobile data on your phone, and the Mac on a stable connection.

---

## 1. The problem (1 minute)
"At busy times people crowd the entrance, nobody knows how long they'll wait, and staff are calling
names. This gives every group a token, tells them on WhatsApp when their table is ready, and helps
staff fill tables faster, including sharing a 4-seater between two small groups."

## 2. A walk-in at the entrance (3 minutes)
On the host screen:
1. Tap **+ Walk-in**. Enter a made-up mobile, **4 people**, a name. Choose **No** for WhatsApp.
   Tap **Give token**. *Point out:* the token number, and the group appears in the **Waiting** list.
2. Show **Suggested next** at the top: "The system suggests which table to give to whom, fairly, in order."
3. Tap **Confirm**. The table turns **held** (orange).
4. Tap the token → **Mark arrived** → **Seat now**. The table shows diners (blue).
5. Tap the table → **Complete dining · token …** → **Yes, they have left**. "As soon as a table is free, the next group is suggested."

## 3. A customer books on WhatsApp (4 minutes): the highlight
Hold your phone so the owner can see it.
1. Send **Hi**. The bot greets in **Tamil and English** and asks for a language. Choose **தமிழ்**.
   "Every message is in Tamil or English, whichever the customer picks."
2. Tap **வரிசையில் சேர** (Join the queue) → **2 பேர்** → sharing **ஆம்** → **உறுதி செய்** (Confirm).
3. *Point at the tablet:* the token appears on the host screen **straight away**.
4. On the phone, tap **எனது நிலை** (My status): token, people and place in the queue.
5. On the host screen, **Confirm** a table for that token. Within seconds the phone shows
   **"your table is ready — Table N"**.
6. **Mark arrived** → **Seat now**: the phone says **"Enjoy your meal!"**.

Optional, if time allows: from the phone's status message, tap **Change people**, choose 3. The request
appears under **Requests** on the host screen; tap **Approve**, and the phone gets "change approved".

## 4. Table sharing (2 minutes)
1. Add two walk-ins of **2 people** each, both **Yes, can share**.
2. **Suggested next** offers both groups **one 4-seater, side A and side B**. Tap **Confirm**.
3. "Small groups who agree to share get seated sooner, and every seat gets used."
4. Seat both groups, then tap the table → **Complete dining** for one of them. "One group leaves, and only its
   side is freed. The other group keeps eating, and the free side is offered to the next group that agreed to share."

## 5. When things go wrong (2 minutes)
- **Internet or screen down:** "Staff switch to the printed paper sheet (P1, P2…). When the screen works
  again, they enter those tokens under **Paper tokens**, and nobody loses their place."
  WhatsApp customers are automatically told to register at the entrance.
- **A message can't be sent right away:** "It's tried again for up to about 18 minutes, so a short
  internet drop doesn't lose a 'table ready' message."
- **Emergency** (power cut, kitchen problem): **Admin → Restaurant → Emergency closure** messages every
  waiting WhatsApp customer at once. *Describe it; don't press it during the demo.*

## 6. What the owner sees (2 minutes)
Open **Admin**:
- **Reports**: day, week or month. Arrivals by hour, how many groups waited through the day, parties
  served, **waiting time by party size**, tables and sharing, staff activity.
- **Staff**: every staff member has their own login.
- **Audit log**: who did what, and when.
- **End of day**: closes the day; token numbers start again at 1 the next day.

## 7. What happens next (1 minute)
"We start slowly: one week at quiet times only, with paper as a backup, then all day if it goes well."
Then hand over the **one-page summary** (docs/owner-summary.md) and talk through what they would provide.

---

## Questions they may ask

| Question | Answer |
|---|---|
| Does the customer need an app? | No. Only WhatsApp, which they already have. Walk-ins without WhatsApp still get a token at the entrance. |
| What if a customer has no smartphone? | Staff give a token at the entrance as now. WhatsApp updates are optional. |
| Will it message customers who didn't ask? | No. Only customers who wrote to the bot, or walk-ins who said yes at the entrance. |
| What does WhatsApp cost? | Replies to customers who message first are free. Messages to walk-ins (and anything after 24 hours) are charged by Meta per message, a small amount each. See the summary. |
| Can it run without internet? | The queue screen needs the local network; WhatsApp needs internet. If either fails, staff use the paper sheet and enter the tokens later. |
| Is customer data safe? | It stays on the restaurant's own computer, behind staff logins. Phone numbers are not shared. Nightly backups. |
| Can it say "Arya Bhavan" in WhatsApp? | Yes, once the restaurant registers its own WhatsApp Business number and Meta approves the display name. |

---

## After the demo
1. **Admin → End of day**: close any demo tokens.
2. To remove the demo completely, restore the backup from the day before:
   `npm run pilot -- restore <that backup file>`.
3. Note the owner's questions and anything they want changed.
