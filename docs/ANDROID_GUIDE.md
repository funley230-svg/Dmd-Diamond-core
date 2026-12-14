# Running MDIMER on an Android phone

I could not test on a physical Android phone, so these steps are written from how Termux and Chrome are documented to work. If a step does not match your screen, tell me what you see.

## Option A: the full version with Termux (recommended)

Termux is a free terminal app. Get it from **F-Droid** (the Google Play version is out of date). Check the app's own website for the current download.

1. Install Termux. Open it.
2. Allow it to see your files, once: `termux-setup-storage`, then tap Allow.
3. Install Python: `pkg update` then `pkg install python`.
4. Put the project ZIP in your phone's **Download** folder. Then:
   ```
   cd ~
   unzip ~/storage/downloads/MDIMER_DMD_Educational_Prototype.zip
   cd dmd-mdimer
   python3 backend/server.py
   ```
5. Open Chrome and go to `http://localhost:8080`.
6. To stop, go back to Termux and press `Ctrl` + `C` (the Termux keyboard has a CTRL key).

Your demo data is saved in `dmd-mdimer/data/dmd-educational.sqlite3`.

## Option B: browser only

Open `frontend/index.html` in a browser that can open local files. Some Android file managers hand Chrome a special address and the page may show blank. If that happens, use Option A.

## Safety rules while testing

- Do not type real passwords, recovery phrases or card details into this app. It never asks for them.
- Do not put the server on public Wi-Fi with `--host 0.0.0.0`.
- Do not share a link and ask anyone for money.

---

# اینڈرائیڈ فون پر MDIMER چلانا (اردو)

میں اسے اصلی اینڈرائیڈ فون پر نہیں چلا سکا، اس لیے یہ ہدایات ایپس کی دستاویزات کے مطابق لکھی ہیں۔ اگر کوئی قدم آپ کی اسکرین سے نہ ملے تو مجھے بتائیں کہ آپ کو کیا نظر آ رہا ہے۔

## طریقہ اے: مکمل ورژن (Termux کے ساتھ، سفارش کردہ)

Termux ایک مفت ٹرمینل ایپ ہے۔ اسے **F-Droid** سے لیں (Google Play والا ورژن پرانا ہے)۔

1. Termux انسٹال کر کے کھولیں۔
2. ایک بار فائلوں تک رسائی دیں: `termux-setup-storage` لکھیں اور Allow دبائیں۔
3. Python لگائیں: `pkg update` پھر `pkg install python`۔
4. پروجیکٹ کی ZIP فائل فون کے **Download** فولڈر میں رکھیں، پھر یہ لکھیں:
   ```
   cd ~
   unzip ~/storage/downloads/MDIMER_DMD_Educational_Prototype.zip
   cd dmd-mdimer
   python3 backend/server.py
   ```
5. Chrome کھول کر `http://localhost:8080` پر جائیں۔
6. بند کرنے کے لیے Termux میں `Ctrl` + `C` دبائیں۔

ڈیمو ڈیٹا `dmd-mdimer/data/dmd-educational.sqlite3` میں محفوظ ہوتا ہے۔

## طریقہ بی: صرف براؤزر

`frontend/index.html` کو ایسے براؤزر میں کھولیں جو لوکل فائلیں کھول سکے۔ بعض اینڈرائیڈ فائل مینیجرز کے ساتھ صفحہ خالی آ سکتا ہے، ایسی صورت میں طریقہ اے استعمال کریں۔

## حفاظتی اصول

- اس ایپ میں اصلی پاس ورڈ، ریکوری فریز یا کارڈ کی معلومات کبھی نہ لکھیں۔ یہ ایپ ایسی چیزیں مانگتی ہی نہیں۔
- عوامی وائی فائی پر `--host 0.0.0.0` کے ساتھ سرور نہ چلائیں۔
- کسی کو لنک بھیج کر پیسے نہ مانگیں۔
