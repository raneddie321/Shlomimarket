// Region names a shop owner may write as delivery areas, and their towns.
const regions = {
  'גוש דן':
    'תל אביב,תל אביב יפו,יפו,רמת גן,גבעתיים,בני ברק,חולון,בת ים,פתח תקווה,ראשון לציון,אור יהודה,יהוד,יהוד מונוסון,קריית אונו,גבעת שמואל,אזור,רמת השרון,הרצליה,סביון,גני תקווה,בית דגן,כפר חב״ד,מקווה ישראל,כפר שמריהו',
  השרון:
    'רמת השרון,הרצליה,הוד השרון,כפר סבא,רעננה,נתניה,כפר יונה,קדימה צורן,קדימה,צורן,תל מונד,אבן יהודה,טירה,טייבה,קלנסווה,כוכב יאיר,כוכב יאיר צור יגאל,צור יגאל,צור יצחק,פרדסיה,אליכין,חדרה,ג׳לג׳וליה,כפר ברא,כפר שמריהו,רשפון,בני ציון,גן חיים,צופית,שדה ורבורג,בית יצחק,בית יצחק שער חפר,אודים,יקום,געש,שפיים,בית יהושע,תל יצחק,נורדיה,מכמורת',
  השפלה:
    'ראשון לציון,רחובות,נס ציונה,לוד,רמלה,יבנה,גדרה,גן יבנה,אשדוד,מזכרת בתיה,קריית עקרון,באר יעקב,בני עייש,מודיעין,מודיעין מכבים רעות,שוהם,אלעד,ראש העין,קריית מלאכי,בית שמש,קדרון,בית עובד,עיינות,כפר אהרון,צפריה,ניר צבי,גינתון,בן שמן,חשמונאים,מודיעין עילית',
}
regions['המרכז'] = Object.values(regions).join(',')
const clean = (s) =>
  s
    .replace(/["'׳״’.]/g, '')
    .replace(/[-־–\s]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/קריית/g, 'קרית')
    .replace(/תקווה/g, 'תקוה')
const short = {
  תא: 'תל אביב',
  ראשלצ: 'ראשון לציון',
  פת: 'פתח תקוה',
  רג: 'רמת גן',
}
const areaOf = (zone) => {
  const name = clean(zone).replace(/^(כל )?(אזור |איזור )?/, '')
  const key = Object.keys(regions).find(
    (r) => clean(r).replace(/^ה/, '') === name.replace(/^ה/, ''),
  )
  return key && regions[key].split(',').map(clean)
}
export function delivers(zones, city) {
  const list = zones
    .split(',')
    .map((z) => z.trim())
    .filter(Boolean)
  if (!list.length || list.includes(city.trim())) return true
  const areas = list.map(areaOf)
  // Region towns are listed in Hebrew, so other alphabets are left to the shop.
  if (areas.some(Boolean) && !/[א-ת]/.test(city)) return true
  const wanted = short[clean(city)] || clean(city)
  return list.some((z, i) => (areas[i] || [clean(z)]).includes(wanted))
}
