/**
 * @fileoverview Plain explanations of the monitor's events: what it means, likely causes
 * and what to do. Fixed texts, so an explanation never leaves the house or waits for a model.
 * @module Contacts/home/network/eventHelp
 */

import type { HomeLang } from '../strings';

export interface EventHelp {
  what: string;
  why: string;
  todo: string;
}

type Both = Record<HomeLang, EventHelp>;

const help = (
  en: [what: string, why: string, todo: string],
  he: [what: string, why: string, todo: string],
): Both => ({
  en: { what: en[0], why: en[1], todo: en[2] },
  he: { what: he[0], why: he[1], todo: he[2] },
});

/** One entry per event type the collector writes */
export const EVENT_HELP: Readonly<Record<string, Both>> = {
  new_device: help(
    [
      'A device joined your network that the monitor has never seen before.',
      'A guest, a new gadget, or a phone that changed its private address.',
      'Open the device. If you know it, give it a name. If you do not, look for it in the router app and block it there, then change the Wi-Fi password.',
    ],
    [
      'מכשיר שהניטור לא ראה מעולם הצטרף לרשת.',
      'אורח, מכשיר חדש, או טלפון שהחליף את הכתובת הפרטית שלו.',
      'פתחו את המכשיר. אם אתם מכירים אותו, תנו לו שם. אם לא, חפשו אותו באפליקציית הנתב, חסמו אותו שם והחליפו את סיסמת ה-Wi-Fi.',
    ],
  ),
  gateway_mac_changed: help(
    [
      'The address of your router now belongs to different hardware. This can mean that a device pretends to be the router to read your traffic.',
      'You replaced the router or a mesh unit, or a firmware update changed it. If neither happened, treat it as an attack.',
      'If you did not change the router, do not enter passwords on this network. Restart the router and check its app for unknown devices.',
    ],
    [
      'הכתובת של הנתב שייכת עכשיו לחומרה אחרת. ייתכן שמכשיר מתחזה לנתב כדי לקרוא את התעבורה שלכם.',
      'החלפתם נתב או יחידת Mesh, או שעדכון תוכנה שינה אותה. אם לא, התייחסו לכך כאל תקיפה.',
      'אם לא החלפתם נתב, אל תזינו סיסמאות ברשת הזו. הפעילו מחדש את הנתב ובדקו באפליקציה שלו אם יש מכשירים לא מוכרים.',
    ],
  ),
  ip_conflict: help(
    [
      'Two devices use the same IP address, so either of them may lose its connection from time to time.',
      'A device with a manually set address, or a router that restarted and gave the address to someone else.',
      'Turn both devices off and on. If it returns, set the one with the manual address to automatic.',
    ],
    [
      'שני מכשירים משתמשים באותה כתובת IP, ולכן כל אחד מהם עלול להתנתק מדי פעם.',
      'מכשיר עם כתובת שהוגדרה ידנית, או נתב שהופעל מחדש ונתן את הכתובת למכשיר אחר.',
      'כבו והדליקו את שני המכשירים. אם זה חוזר, העבירו את המכשיר עם הכתובת הידנית לכתובת אוטומטית.',
    ],
  ),
  decoy_touch: help(
    [
      'A device connected to a decoy: a fake service on the Raspberry Pi that nothing should ever use. The decoy gives no access to anything.',
      'Malware or a person looking for weak devices, a network scanner app, or a test that you ran.',
      'Check which device it was. If you did not run a scan from it, disconnect it from the network and scan it for malware.',
    ],
    [
      'מכשיר התחבר למלכודת: שירות מזויף ב-Raspberry Pi ששום דבר לא אמור להשתמש בו. המלכודת אינה נותנת גישה לשום דבר.',
      'תוכנה זדונית או אדם שמחפש מכשירים חלשים, אפליקציה לסריקת רשת, או בדיקה שהרצתם.',
      'בדקו איזה מכשיר זה היה. אם לא הרצתם ממנו סריקה, נתקו אותו מהרשת ובדקו אם יש בו תוכנה זדונית.',
    ],
  ),
  port_scan: help(
    [
      'One device tried several decoys in a short time. This is how someone looks for a way into other devices.',
      'A network scanner app, a security program that checks the network, or malware.',
      'If you did not run a scan from this device, disconnect it from the network and scan it for malware.',
    ],
    [
      'מכשיר אחד ניסה כמה מלכודות בזמן קצר. כך מחפשים דרך להיכנס למכשירים אחרים.',
      'אפליקציה לסריקת רשת, תוכנת אבטחה שבודקת את הרשת, או תוכנה זדונית.',
      'אם לא הרצתם סריקה מהמכשיר הזה, נתקו אותו מהרשת ובדקו אם יש בו תוכנה זדונית.',
    ],
  ),
  internet_down: help(
    [
      'The monitor could not reach the internet.',
      'A fault at the provider, a router that restarted, or a loose cable.',
      'Usually nothing: it reports when the connection is back. If it stays down, restart the router, then call the provider.',
    ],
    [
      'הניטור לא הצליח להגיע לאינטרנט.',
      'תקלה אצל הספק, נתב שהופעל מחדש, או כבל רופף.',
      'בדרך כלל אין צורך לעשות דבר: תופיע הודעה כשהחיבור יחזור. אם הניתוק נמשך, הפעילו מחדש את הנתב ואז פנו לספק.',
    ],
  ),
  internet_up: help(
    [
      'The internet connection is back after an outage.',
      'The fault ended by itself or the router finished restarting.',
      'Nothing. If outages repeat, show the list under "Stability" to the provider.',
    ],
    [
      'החיבור לאינטרנט חזר אחרי ניתוק.',
      'התקלה הסתיימה מעצמה או שהנתב סיים לעלות מחדש.',
      'אין צורך לעשות דבר. אם הניתוקים חוזרים, הראו לספק את הרשימה תחת "יציבות".',
    ],
  ),
  latency_anomaly: help(
    [
      'The internet answers much more slowly than usual at this time. Calls and games may stutter.',
      'A large download or backup at home, weak Wi-Fi near the Raspberry Pi, or load at the provider.',
      'Check whether something at home is downloading. If it happens every evening, the provider is overloaded.',
    ],
    [
      'האינטרנט עונה לאט בהרבה מהרגיל לשעה הזו. שיחות ומשחקים עלולים לקרטע.',
      'הורדה או גיבוי גדולים בבית, Wi-Fi חלש ליד ה-Raspberry Pi, או עומס אצל הספק.',
      'בדקו אם משהו בבית מוריד קבצים. אם זה קורה בכל ערב, כנראה שיש עומס אצל הספק.',
    ],
  ),
  wan_spike: help(
    [
      'Much more data than usual passed between your home and the internet.',
      'An update, a backup, a video upload, or a game download. An unexplained upload can also be malware.',
      'If you recognise the activity, clear the alert. If uploads repeat without a reason, check which computer is active at those times.',
    ],
    [
      'עברו הרבה יותר נתונים מהרגיל בין הבית לאינטרנט.',
      'עדכון, גיבוי, העלאת סרטון או הורדת משחק. העלאה בלי הסבר יכולה להיות גם תוכנה זדונית.',
      'אם אתם מזהים את הפעילות, נקו את ההתראה. אם העלאות חוזרות בלי סיבה, בדקו איזה מחשב פעיל בשעות האלה.',
    ],
  ),
  wan_reconnect: help(
    [
      'The router lost its line to the provider and connected again.',
      'A short fault at the provider, a router update, or a restart.',
      'Nothing for a single event. If it happens several times a week, report it to the provider.',
    ],
    [
      'הנתב איבד את הקו לספק והתחבר מחדש.',
      'תקלה קצרה אצל הספק, עדכון של הנתב או הפעלה מחדש.',
      'במקרה בודד אין צורך לעשות דבר. אם זה קורה כמה פעמים בשבוע, דווחו לספק.',
    ],
  ),
  upnp_mapping_added: help(
    [
      'A device asked the router to open a port, so computers on the internet can now connect to it.',
      'A game console, a torrent program, a camera or a remote access program does this by itself. Malware can too.',
      'Check which device and port it was. If you do not need it, close the program or turn UPnP off in the router app.',
    ],
    [
      'מכשיר ביקש מהנתב לפתוח פורט, ולכן מחשבים באינטרנט יכולים עכשיו להתחבר אליו.',
      'קונסולת משחקים, תוכנת טורנט, מצלמה או תוכנת גישה מרחוק עושות זאת לבד. גם תוכנה זדונית יכולה.',
      'בדקו איזה מכשיר ואיזה פורט. אם אין בכך צורך, סגרו את התוכנה או כבו את UPnP באפליקציית הנתב.',
    ],
  ),
  upnp_mapping_removed: help(
    [
      'A port that was open to the internet is closed again.',
      'The program that asked for it was closed, or the request expired.',
      'Nothing. This is the safer state.',
    ],
    [
      'פורט שהיה פתוח לאינטרנט נסגר.',
      'התוכנה שביקשה אותו נסגרה, או שתוקף הבקשה פג.',
      'אין צורך לעשות דבר. זה המצב הבטוח יותר.',
    ],
  ),
  public_ip_changed: help(
    [
      'Your home has a new address on the internet.',
      'Providers change it from time to time, mostly after a reconnect.',
      'Nothing, unless you gave the old address to someone who connects to your home.',
    ],
    [
      'לבית שלכם יש כתובת חדשה באינטרנט.',
      'ספקים מחליפים אותה מדי פעם, בעיקר אחרי התחברות מחדש.',
      'אין צורך לעשות דבר, אלא אם מסרתם את הכתובת הישנה למי שמתחבר לבית.',
    ],
  ),
  new_open_port: help(
    [
      'A device now accepts connections on a port that was closed before. Only devices in your home can reach it.',
      'A program was installed or started, an update added a feature, or sharing was turned on.',
      'Open the device to see the port and its usual use. If you do not recognise it, check what was installed on that device.',
    ],
    [
      'מכשיר מקבל עכשיו חיבורים בפורט שהיה סגור קודם. רק מכשירים בבית יכולים להגיע אליו.',
      'תוכנה הותקנה או הופעלה, עדכון הוסיף יכולת, או ששיתוף הופעל.',
      'פתחו את המכשיר כדי לראות את הפורט ואת השימוש הרגיל בו. אם אינכם מזהים אותו, בדקו מה הותקן במכשיר.',
    ],
  ),
  speed_low: help(
    [
      'Three speed tests in a row were less than half as fast as usual.',
      'Load at the provider, heavy use at home during the tests, or weaker Wi-Fi at the Raspberry Pi.',
      'Run a speed test on a computer connected by cable. If that is slow too, call the provider.',
    ],
    [
      'שלוש בדיקות מהירות ברצף היו איטיות מחצי המהירות הרגילה.',
      'עומס אצל הספק, שימוש כבד בבית בזמן הבדיקות, או Wi-Fi חלש יותר ב-Raspberry Pi.',
      'הריצו בדיקת מהירות במחשב שמחובר בכבל. אם גם היא איטית, פנו לספק.',
    ],
  ),
  sensor_started: help(
    [
      'The network monitor started.',
      'An update, or the Raspberry Pi restarted.',
      'Nothing. If it appears many times a day, the Raspberry Pi may have a power or memory problem.',
    ],
    [
      'ניטור הרשת הופעל.',
      'עדכון, או הפעלה מחדש של ה-Raspberry Pi.',
      'אין צורך לעשות דבר. אם זה מופיע פעמים רבות ביום, ייתכן שיש ל-Raspberry Pi בעיית חשמל או זיכרון.',
    ],
  ),
};

const BY_TYPE = new Map(Object.entries(EVENT_HELP));

const UNKNOWN: Both = help(
  [
    'The monitor reported something this page does not know yet.',
    'The monitor is newer than this page.',
    'Read the message above. An update of Echo will explain it.',
  ],
  [
    'הניטור דיווח על משהו שהדף הזה עדיין לא מכיר.',
    'הניטור חדש יותר מהדף.',
    'קראו את ההודעה למעלה. עדכון של Echo יסביר אותה.',
  ],
);

/**
 * The explanation of an event type.
 * @param type - Event type, or null
 * @param lang - Language
 * @returns The three parts; a general text for a type this build does not know
 */
export const eventHelp = (type: string | null, lang: HomeLang): EventHelp =>
  (BY_TYPE.get(type ?? '') ?? UNKNOWN)[lang];
