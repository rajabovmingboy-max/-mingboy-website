MINGBOY SAYTI — O‘RNATISH YO‘RIQNOMASI (Windows 10)

TALABLAR
1. Node.js LTS: https://nodejs.org/
2. Windows kompyuterda ushbu ZIP faylni alohida papkaga chiqaring.

BIRINCHI MARTA ISHGA TUSHIRISH
1. Papka ichida .env.example faylidan nusxa oling va nusxasini .env deb nomlang.
2. .env faylini Notepad bilan oching.
3. ADMIN_USERNAME=mingboy qatorini xohlasangiz o‘zgartiring.
4. ADMIN_PASSWORD o‘rniga uzun, noyob va kuchli parol yozing.
5. SESSION_SECRET o‘rniga kamida 32 belgidan iborat tasodifiy maxfiy matn yozing.
6. Saqlang.
7. Papka ichida Shift + sichqonchaning o‘ng tugmasi -> Open PowerShell window here.
8. Quyidagi buyruqlarni ketma-ket kiriting:

   npm install
   npm start

Sayt: http://localhost:3000
Admin panel: http://localhost:3000/admin.html

MUHIM
- Birinchi ishga tushishda data/mingboy.sqlite bazasi avtomatik yaratiladi.
- Admin login va parol .env faylidan olinadi.
- .env faylini hech kimga yubormang va internetga yuklamang.
- Saytni internetga chiqarishdan oldin HTTPS, doimiy session store, zaxira nusxa,
  fayl yuklash xavfsizligi va hosting sozlamalarini yakunlash kerak.
- Hozirgi versiya boshlang‘ich MVP: mahsulotlar, ijtimoiy havolalar, murojaatlar,
  admin javoblari va 1 soatlik Telegram yo‘naltirish oqimi mavjud.
- Telegram manzili: https://t.me/mingb0y
- 1 soatlik hisob serverda murojaat yaratilgan vaqtdan boshlanadi. Foydalanuvchi
  murojaat yuborgandan keyingi sahifada holatni tekshirib turadi. Javob berilsa,
  Telegram taklifi ko‘rsatilmaydi.

KEYINGI RIVOJLANTIRISH
- Admin parolini panel ichidan almashtirish
- Banner/reklama bo‘limi va YouTube video kartalari
- Sayt tashrif statistikasi
- Admin uchun xavfsiz HTTPS hosting va avtomatik backup
