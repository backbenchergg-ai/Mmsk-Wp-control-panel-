# WhatsApp Bill Bot (Busy → WhatsApp Group)

Busy billing software এ বিল হওয়ার সাথে সাথে:
1. Customer একটা **WhatsApp group** এ automatic **add** হবে (bot account টা সেই group এর **admin** থাকবে) — **group এ বিল নিয়ে কোনো details/message যাবে না**, খালি customer add হবে
2. বিলের পুরো message customer কে **ব্যক্তিগতভাবে (personal chat)** যাবে

WhatsApp login হয় **QR scan** দিয়ে (Baileys library), পুরো server **Render** এ deploy হয়, code থাকে আপনার **GitHub** এ।

---

## কীভাবে কাজ করে

```
Busy billing ──(SMS gateway URL)──> এই server (Render) ──┬> Group   : খালি customer add (কোনো message নেই)
                                                         └> Customer: personal বিল message
```

Busy এর SMS configuration এ আপনি একটা custom URL দেবেন। বিল save হলে Busy সেই URL কে call করবে, আর এই server বাকি কাজটা করবে।

Group খোঁজার দুটো উপায়:
- **Primary:** `GROUP_INVITE_LINK` env variable এ group এর invite link দিন — bot প্রথমবার নিজে থেকেই ওই group এ **join** হয়ে নেবে
- **Fallback:** invite link কাজ না করলে `GROUP_NAME` দিয়ে নাম মিলিয়ে খোঁজা হবে

---

## ১. Render এ deploy করুন

1. [render.com](https://render.com) এ GitHub দিয়ে login করুন
2. **New → Web Service** → আপনার GitHub repo select করুন
3. Settings:
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
4. **Environment Variables** এ এগুলো দিন:

   | Key | Value |
   |---|---|
   | `API_KEY` | **ঐচ্ছিক** — না দিলেও চলবে, panel এ যে URL দেখাবে সেটাই সরাসরি কাজ করবে। নিরাপত্তার জন্য নিজের একটা secret word দিতে পারেন (যেমন: `myshop-secret-2026`) |
   | `GROUP_INVITE_LINK` | group এর invite link (যেমন: `https://chat.whatsapp.com/BSeCjchtIrn5KcDy7JszhQ`) |
   | `GROUP_NAME` | ঐচ্ছিক fallback — group এর হুবহু নাম |
   | `SHOP_NAME` | দোকানের নাম (bill message এ দেখাবে) |
   | `COUNTRY_CODE` | `91` (India) / `880` (Bangladesh) |
   | `AUTH_DIR` | `/data/auth` |

5. **Paid plan (Starter+)** হলে **Disks** section এ একটা disk add করুন:
   - Mount Path: `/data`, Size: 1 GB
   - এতে WhatsApp session save থাকবে, বারবার QR scan করতে হবে না
6. **Create Web Service** click করুন

   > **Free plan এ চালালে:** persistent disk থাকে না + server ১৫ মিনিট inactive থাকলে sleep করে। তাই WhatsApp বারবার disconnect হবে ও QR আবার scan করতে হবে। সাথে থাকতে চাইলে [UptimeRobot](https://uptimerobot.com) (free) থেকে প্রতি ৫ মিনিটে আপনার Render URL ping করতে দিন।

Deploy শেষে আপনার URL পাবেন, যেমন: `https://whatsapp-bill-bot-xxxx.onrender.com`

---

## ২. Main panel খুলুন — Busy তে বসানোর link copy করুন

Browser এ আপনার app এর main panel (dashboard) খুলুন — key lagbe na:

```
https://mmsk-wp-control-panel-0alm.onrender.com/
```

Main panel এ এই জিনিসগুলো পাবেন:
- **WhatsApp login QR** — status "Not Connected" হলে QR box নিজেই দেখাবে
- **"Busy te bosanor URL"** box + **COPY** button — **এটাই Busy তে বসানোর link**
- **Customer Add Panel** + **Activity Log**

Busy তে বসানোর link টা দেখতে এমন (main panel এ COPY চাপলে আপনার আসল domain ও key সহ exact URL টাই copy হবে — **কিছু replace করতে হবে না**):

```
https://mmsk-wp-control-panel-0alm.onrender.com/sms?key=change-this-secret-key&mobile=<mob>&message=<text>
```

- `mmsk-wp-control-panel-0alm.onrender.com` → আপনার Render app এর URL
- `key=change-this-secret-key` → built-in default key, **কিছু বদলাতে হবে না** — panel থেকে copy করা URL সরাসরি paste করলেই কাজ করবে। Render এ নিজের `API_KEY` set করলে panel সেই key সহ URL দেখাবে
- `<mob>` আর `<text>` → Busy নিজে থেকেই customer এর mobile number আর SMS text বসিয়ে দেবে

এই copied URL টাই Busy এর main panel এ paste করতে হবে — নিচের section ৪ এ ধাপে ধাপে দেওয়া আছে।

---

## ৩. WhatsApp QR দিয়ে login করুন

1. Main panel এ status **Not Connected** থাকলে QR box নিজেই দেখাবে (৩ সেকেন্ড অন্তর refresh হয়)। চাইলে পুরনো page টাও খুলতে পারেন:
   ```
   https://mmsk-wp-control-panel-0alm.onrender.com/qr?key=change-this-secret-key
   ```
2. আপনার phone এ WhatsApp খুলুন → **Settings → Linked Devices → Link a Device**
3. দেখা QR টা scan করুন
4. Status **Connected - Ready** দেখালেই কাজ শেষ
5. Session `/data/auth` folder এ save থাকে — restart হলেও আবার scan করতে হবে না (disk থাকলে)

### Group admin করুন (জরুরি)

- QR scan করার সময় **যে WhatsApp account ব্যবহার করবেন** — সেটাই bot account
- ওই account টা group এর invite link থেকে নিজে join হয়ে যাবে (বা আপনি হাতে ঢুকিয়ে দিন)
- Customer add করার জন্য group admin কে **bot account টাকে Admin বানাতে হবে**:
  Group → Group info → বট account এর উপর tap → **Make group admin**
- Group admin panel এ **“Approve new members”** off থাকা ভালো, নাহলে add হওয়ার আগে অনুমোদন লাগবে

> Status দেখতে: `/status?key=change-this-secret-key` (অথবা main panel এর status pill)
> শুধু কোনো number WhatsApp এ আছে কিনা দেখে নিতে চাইলে প্রথমবার `/bill` দিয়ে test করে দেখুন।

---

## ৪. Busy তে copied link paste করুন (SMS gateway configure)

Busy এর main panel এ যান (version অনুযায়ী menu-র নাম একটু ভিন্ন হতে পারে):

**Administration → Configuration → SMS API Configuration → Add New Format**

1. **SMS API** field এ main panel থেকে copy করা URL টা paste করুন:
   ```
   https://mmsk-wp-control-panel-0alm.onrender.com/sms?key=change-this-secret-key&mobile=<mob>&message=<text>
   ```
2. Parameter ম্যাপ করুন:
   - **Mobile** = `<mob>`
   - **Message** = `<text>`
3. Format save করুন, এবং voucher/bill এর SMS setting এ এই format টা **on** করে দিন

Busy তে যদি শুধু free-text message পাঠানো যায়, তাহলেও একই `/sms` URL কাজ করবে — message থেকে bill no, amount ও date নিজেই বের করে নেবে (`src/bill.js` এর parsing)।

Bill no / amount / party আলাদা field হিসেবে পাঠাতে চাইলে `/bill` endpoint ব্যবহার করুন (main panel এর দ্বিতীয় box এ manual test URL হিসেবে আছে):

```
https://mmsk-wp-control-panel-0alm.onrender.com/bill?key=change-this-secret-key&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}&party={PARTY}&date={DATE}
```

গুরুত্বপূর্ণ:

- **Group এ কোনো message যাবে না** — শুধু customer টা group এ add হবে (bot account admin হিসেবে)
- **Customer এর personal chat এ** পুরো বিল যাবে:
  ```
  *My Shop* - Aapnar Bill
  Bill No : 1023
  Party   : Rahim Traders
  Amount  : Rs. 1500
  Date    : 12-12-2026

  Dhonnobad! Aapnar kharid er jonno.
  ```
  Message text গুলো `src/whatsapp.js` এর `sendBill()` ফাংশনে edit করা যায়।

---

## ৫. Test করুন

Deploy + QR login এর পর, browser থেকে (বা একটা dummy bill দিয়ে):

```
https://mmsk-wp-control-panel-0alm.onrender.com/bill?key=change-this-secret-key&mobile=9876543210&billno=TEST1&amount=500&party=Test Party
```

- Customer টা group এ add হবে (group এ কোনো message যাবে না) + customer এর personal chat এ পুরো বিল যাবে
- Response JSON এ `added` (group add status) আর `personalMessage` (personal bill status) দেখাবে — `added` / `already_in_group` / `cannot_add` ইত্যাদি
- Main panel এর **Activity Log** এও প্রতিটা add/bill event দেখা যাবে

Group এ নিজে কোনো message পাঠাতে চাইলে:

```
https://mmsk-wp-control-panel-0alm.onrender.com/send?key=change-this-secret-key&text=Hello%20customers!
```

---

## Troubleshooting

| সমস্যা | সমাধান |
|---|---|
| `NOT_CONNECTED` | Main panel এ (বা `/qr` page এ) গিয়ে QR scan করুন |
| `GROUP_NOT_FOUND` | `GROUP_INVITE_LINK` ঠিক আছে কিনা দেখুন — WhatsApp invite link **expire/reset** হলে নতুন link নিয়ে env variable update করে redeploy করুন। অথবা `GROUP_NAME` দিয়ে নাম মিলান; bot account কে group এ ঢুকিয়ে দিন |
| `cannot_add (403)` | প্রথমে দেখুন **bot account টা group এর Admin কিনা** — admin না হলে add করতে পারবে না। Admin থাকলেও customer এর privacy setting এ group add block থাকতে পারে বা number টা WhatsApp এ নেই। তখনও personal bill যাবে |
| Group join হচ্ছে না | Invite link এ “Approve new members” চালু থাকলে বট join করতে পারবে না — বন্ধ করুন, বা বট account কে হাতে ঢুকিয়ে দিন |
| `number_not_on_whatsapp (404)` | Busy তে mobile number field ভুল/খালি আছে |
| Panel এ "sent" দেখাচ্ছে কিন্তু customer bill পাচ্ছে না | Activity Log এ দেখুন — **"Bill DELIVERED"** na asle number টা ভুল যাচ্ছে: ১০ digit Bangladeshi number (যেমন 1712345678) হলে Render এ `COUNTRY_CODE=880` দিন (India হলে `91`)। Log এ যে number দেখাচ্ছে (`919****xxxx`) সেটা আসল number এর সাথে মিলিয়ে দেখুন |
| বারবার disconnect / QR চাইছে | Render disk (`/data`) mount আছে কিনা দেখুন; free plan হলে disk নেই — paid plan নিন |
| Server ঘুমিয়ে যাচ্ছে (free plan) | UptimeRobot দিয়ে ping setup করুন, বা paid plan নিন |
| Phone number 10 digit হলে | নিজে থেকেই `COUNTRY_CODE` (91/880) যোগ হয়; `0` prefix থাকলেও ঠিক হয় |

---

## সতর্কতা (গুরুত্বপূর্ণ)

- এটা WhatsApp এর **unofficial** library (Baileys) ব্যবহার করে। WhatsApp এর নিয়মে unofficial automation করলে **account ban হওয়ার ঝুঁকি** আছে। একটা **আলাদা business number** ব্যবহার করাই ভালো, bulk/spam message করবেন না।
- `API_KEY` set না করলে built-in default key (`change-this-secret-key`) চলে — এটা code এ সবাই দেখতে পায়, তাই নিরাপত্তার জন্য নিজের `API_KEY` set করা ভালো। `API_KEY` কে কাউকে দেবেন না — যে জানবে সে-ই আপনার WhatsApp দিয়ে message পাঠাতে পারবে।
- WhatsApp Web এর মতো একই account একসাথে অনেক জায়গায় login করালে সমস্যা হয় — এই bot টা এক জায়গায় (Render) চালান।

---

## ফাইল স্ট্রাকচার

```
├── server.js          # Express API + main dashboard (QR + logs + Busy URL copy box)
├── src/
│   ├── whatsapp.js    # Baileys: QR login, reconnect, group add, personal bill
│   ├── bill.js        # Busy request/message থেকে bill data parse
│   └── config.js      # env variables + phone number normalize
├── package.json
├── render.yaml        # Render deploy config (disk সহ)
└── .env.example       # local test এর জন্য env template
```
