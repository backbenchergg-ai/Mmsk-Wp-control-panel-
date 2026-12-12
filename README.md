# WhatsApp Bill Bot (Busy → WhatsApp Group)

Busy billing software এ বিল হওয়ার সাথে সাথে:
1. Customer একটা **WhatsApp group** এ automatic **add** হবে (bot account টা সেই group এর **admin** থাকবে) — **group এ বিল নিয়ে কোনো details/message যাবে না**, খালি customer add হবে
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
   | `API_KEY` | নিজের একটা secret word (যেমন: `myshop-secret-2026`) |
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

## ৩. WhatsApp QR দিয়ে login করুন

1. Browser এ খুলুন:
   ```
   https://your-app.onrender.com/qr?key=YOUR_API_KEY
   ```
2. আপনার phone এ WhatsApp খুলুন → **Settings → Linked Devices → Link a Device**
3. Browser এ দেখা QR টা scan করুন
4. Page এ **Connected!** দেখালেই কাজ শেষ
5. Session `/data/auth` folder এ save থাকে — restart হলেও আবার scan করতে হবে না (disk থাকলে)

### Group admin করুন (জরুরি)

- QR scan করার সময় **যে WhatsApp account ব্যবহার করবেন** — সেটাই bot account
- ওই account টা group এর invite link থেকে নিজে join হয়ে যাবে (বা আপনি হাতে ঢুকিয়ে দিন)
- Customer add করার জন্য group admin কে **bot account টাকে Admin বানাতে হবে**:
  Group → Group info → বট account এর উপর tap → **Make group admin**
- Group admin panel এ **“Approve new members”** off থাকা ভালো, নাহলে add হওয়ার আগে অনুমোদন লাগবে

> Status দেখতে: `/status?key=YOUR_API_KEY`
> শুধু কোনো number WhatsApp এ আছে কিনা দেখে নিতে চাইলে প্রথমবার `/bill` দিয়ে test করে দেখুন।

---

## ৪. Busy তে SMS gateway configure করুন

Busy এর version অনুযায়ী menu-র নাম একটু ভিন্ন হতে পারে (সাধারণত: **Administration → Configuration → SMS Configuration / User-defined SMS Gateway**, এবং voucher/event based SMS on করতে হয়)। সেখানে Custom HTTP URL হিসেবে এটা দিন:

```
https://your-app.onrender.com/bill?key=YOUR_API_KEY&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}&party={PARTY}
```

Busy এর SMS setup dialog এ যে **placeholder tags** দেখাবে সেগুলোই ব্যবহার করুন (`{MOBILE}`, `{MESSAGE}`, `{BILLNO}` ইত্যাদি — version ভেদে নাম ভিন্ন হয়)। গুরুত্বপূর্ণ:

- `{MOBILE}` position এ customer এর mobile field টা map হওয়া চাই
- Busy তে যদি শুধু `{MESSAGE}` টাইপ free-text পাঠানো যায়, তাহলে এই URL ব্যবহার করুন — message থেকে bill no ও amount নিজেই বের করে নেবে:
  ```
  https://your-app.onrender.com/sms?key=YOUR_API_KEY&mobile={MOBILE}&message={MESSAGE}
  ```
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
https://your-app.onrender.com/bill?key=YOUR_API_KEY&mobile=9876543210&billno=TEST1&amount=500&party=Test Party
```

- Customer টা group এ add হবে (group এ কোনো message যাবে না) + customer এর personal chat এ পুরো বিল যাবে
- Response JSON এ `added` (group add status) আর `personalMessage` (personal bill status) দেখাবে — `added` / `already_in_group` / `cannot_add` ইত্যাদি

Group এ নিজে কোনো message পাঠাতে চাইলে:

```
https://your-app.onrender.com/send?key=YOUR_API_KEY&text=Hello%20customers!
```

---

## Troubleshooting

| সমস্যা | সমাধান |
|---|---|
| `NOT_CONNECTED` | `/qr` page এ গিয়ে QR scan করুন |
| `GROUP_NOT_FOUND` | `GROUP_INVITE_LINK` ঠিক আছে কিনা দেখুন — WhatsApp invite link **expire/reset** হলে নতুন link নিয়ে env variable update করে redeploy করুন। অথবা `GROUP_NAME` দিয়ে নাম মিলান; bot account কে group এ ঢুকিয়ে দিন |
| `cannot_add (403)` | প্রথমে দেখুন **bot account টা group এর Admin কিনা** — admin না হলে add করতে পারবে না। Admin থাকলেও customer এর privacy setting এ group add block থাকতে পারে বা number টা WhatsApp এ নেই। তখনও personal bill যাবে |
| Group join হচ্ছে না | Invite link এ “Approve new members” চালু থাকলে বট join করতে পারবে না — বন্ধ করুন, বা বট account কে হাতে ঢুকিয়ে দিন |
| `number_not_on_whatsapp (404)` | Busy তে mobile number field ভুল/খালি আছে |
| বারবার disconnect / QR চাইছে | Render disk (`/data`) mount আছে কিনা দেখুন; free plan হলে disk নেই — paid plan নিন |
| Server ঘুমিয়ে যাচ্ছে (free plan) | UptimeRobot দিয়ে ping setup করুন, বা paid plan নিন |
| Phone number 10 digit হলে | নিজে থেকেই `COUNTRY_CODE` (91/880) যোগ হয়; `0` prefix থাকলেও ঠিক হয় |

---

## সতর্কতা (গুরুত্বপূর্ণ)

- এটা WhatsApp এর **unofficial** library (Baileys) ব্যবহার করে। WhatsApp এর নিয়মে unofficial automation করলে **account ban হওয়ার ঝুঁকি** আছে। একটা **আলাদা business number** ব্যবহার করাই ভালো, bulk/spam message করবেন না।
- `API_KEY` কে কাউকে দেবেন না — যে জানবে সে-ই আপনার WhatsApp দিয়ে message পাঠাতে পারবে।
- WhatsApp Web এর মতো একই account একসাথে অনেক জায়গায় login করালে সমস্যা হয় — এই bot টা এক জায়গায় (Render) চালান।

---

## ফাইল স্ট্রাকচর

```
├── server.js          # Express API + /qr login page
├── src/
│   ├── whatsapp.js    # Baileys: QR login, reconnect, group add, personal bill
│   ├── bill.js        # Busy request/message থেকে bill data parse
│   └── config.js      # env variables + phone number normalize
├── package.json
├── render.yaml        # Render deploy config (disk সহ)
└── .env.example       # local test এর জন্য env template
```
