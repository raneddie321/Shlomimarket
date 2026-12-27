# שלומי מרקט

מאגר משותף לאתר החנות ולמערכת הניהול, לשתי אפליקציות Android ולשרת.

| רכיב | קוד |
| --- | --- |
| אתר החנות ו־PWA | [src/main.jsx](src/main.jsx) |
| ממשק הניהול בטלפון, בטאבלט ובמחשב | [src/Management.jsx](src/Management.jsx) ו־[src/Admin.jsx](src/Admin.jsx) |
| אפליקציית Android ללקוחות | [android](android/) |
| אפליקציית Android לצוות | [android-admin](android-admin/) |
| API ומסד נתונים | [api](api/) ו־[db.js](db.js) |
| מתאמי אביב ו־PayPal | [integrations](integrations/) |

## הפעלה מקומית

נדרש Node.js 24. העתיקו את ‎.env.example אל ‎.env והגדירו DATABASE_URL עבור מסד פיתוח נפרד ב־Neon וסיסמה ייחודית ב־STORE_OWNER_PASSWORD. בקובץ הדוגמה מוגדרת סביבת staging. אין לשמור סודות ב־Git.

```sh
npm ci
npm test
npm run build
npm run setup
npm run dev
```

החנות זמינה ב־http://localhost:3000 והניהול ב־http://localhost:3000/admin . הוראות להגדרת העסק, לחיבור הספקים ולפריסה נמצאות ב[מדריך התפעול](OPERATIONS.md).

## בניית אפליקציות Android

שתי האפליקציות טוענות את האתר באמצעות WebView. הכתובת מוגדרת בקבוע HOST בקובצי Market.java. לבנייה ב־Linux נדרשים Java 21, Android SDK Platform 35, Build Tools 34.0.0 ו־ECJ 3.38.0. הגדירו BT כנתיב מוחלט לתיקיית כלי הבנייה, JAR כנתיב אל android.jar ו־ECJ כנתיב אל ecj.jar. הגדירו KEYSTORE כנתיב פרטי למפתח החתימה ו־KEY_PASS כסיסמה בסביבה המקומית בלבד.

```sh
bash android/build.sh
bash android-admin/build.sh
```

קובצי הפלט הם build/ShlomiMarket.apk ו־build/ShlomiAdmin.apk. לעדכון התקנה קיימת נדרש מפתח החתימה המקורי ומספר גרסה מעודכן. המפתח, הסיסמה וקובצי ההתקנה מוחרגים מ־Git. כדי לשמור על קישורי ההורדה באתר בעת פריסה חדשה, העתיקו את שני קובצי ההתקנה אל public לפני בניית האתר בסביבת הפריסה.
