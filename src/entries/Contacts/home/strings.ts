/**
 * @fileoverview Texts of the Home tab in English and Hebrew (FR-04). Every key holds both
 * languages in one tuple, so a key cannot exist in one language only. The app has no wider
 * i18n library yet; the language is the Owner's choice in the tab, else the browser's.
 * @module Contacts/home/strings
 */

import type { AttentionItem, BriefSentence } from './brief';
import { NETWORK_TEXTS } from './network/networkTexts';

/** Supported languages */
export type HomeLang = 'en' | 'he';

/** Each text: [English, Hebrew]. Placeholders are {0}, {1}. */
const L = {
  home: ['Home', 'בית'],
  net_title: ['Network', 'רשת'],
  net_ops: ['Network operations', 'מרכז בקרת הרשת'],
  net_open: ['Open full view', 'פתיחת תצוגה מלאה'],
  net_back: ['Back to Home', 'חזרה לבית'],
  net_expired: [
    'Your session expired. Sign in again to see the network.',
    'תוקף ההתחברות פג. יש להתחבר מחדש כדי לראות את הרשת.',
  ],
  net_more: ['+{0} more not shown', 'ועוד {0} שאינם מוצגים'],
  net_prev: ['Previous', 'הקודם'],
  net_next: ['Next', 'הבא'],
  net_page: ['Page {0} of {1}', 'עמוד {0} מתוך {1}'],
  net_loading: ['Reading the network…', 'קורא את הרשת…'],
  net_offline_t: ['Network monitor offline', 'ניטור הרשת לא מחובר'],
  net_offline_b: [
    'Echo cannot reach the monitor. It tries again by itself.',
    'Echo לא מצליח להגיע לניטור. הוא ינסה שוב לבד.',
  ],
  net_off: ['The network view is not turned on.', 'תצוגת הרשת אינה מופעלת.'],
  net_stale: ['Showing the last values received.', 'מוצגים הערכים האחרונים שהתקבלו.'],
  net_down: ['Download', 'הורדה'],
  net_speedtest: ['Pi download speed (Wi-Fi)', 'מהירות ההורדה של ה-Pi (Wi-Fi)'],
  net_up: ['Upload', 'העלאה'],
  net_mbps: ['Mbit/s', 'מגה־ביט/שנ׳'],
  net_internet: ['Internet', 'אינטרנט'],
  net_online: ['Connected', 'מחובר'],
  net_offline: ['Disconnected', 'מנותק'],
  net_latency: ['Latency', 'זמן תגובה'],
  net_jitter: ['Jitter', 'רעידות'],
  net_loss: ['Packet loss', 'אובדן חבילות'],
  net_devices_online: ['Devices online', 'מכשירים מחוברים'],
  net_devices_new: ['New in 24 h', 'חדשים ב-24 שעות'],
  net_alerts: ['Open alerts', 'התראות פתוחות'],
  net_alerts_none: ['No open alerts', 'אין התראות פתוחות'],
  net_critical: ['{0} critical', '{0} קריטיות'],
  net_topology: ['Live topology', 'מפת רשת חיה'],
  net_isp: ['ISP gateway', 'נתב הספק'],
  net_hub: ['Home mesh', 'רשת ה-Mesh'],
  net_throughput_live: ['Throughput, last 5 minutes', 'תעבורה, 5 הדקות האחרונות'],
  net_throughput_day: ['Throughput, last 24 hours', 'תעבורה, 24 השעות האחרונות'],
  net_latency_day: ['Latency, last 24 hours (ms)', 'זמן תגובה, 24 השעות האחרונות (ms)'],
  net_t_gateway: ['Home router', 'הנתב הביתי'],
  net_t_isp: ['ISP gateway', 'נתב הספק'],
  net_t_cloudflare: ['Cloudflare', 'שרת Cloudflare'],
  net_t_google: ['Google', 'שרת Google'],
  net_nodata: ['No data yet.', 'אין נתונים עדיין.'],
  net_peak: ['Peak {0}', 'שיא {0}'],
  net_link: ['WAN link', 'קו ה-WAN'],
  net_link_up: ['Link is up', 'הקו פעיל'],
  net_link_down: ['Link is down', 'הקו מנותק'],
  net_stability: ['Stability', 'יציבות'],
  net_last_24h: ['Last 24 hours', '24 השעות האחרונות'],
  net_last_7d: ['Last 7 days', '7 הימים האחרונים'],
  net_uptime: ['Uptime', 'זמינות'],
  net_rtt_p50: ['Typical latency (p50)', 'זמן תגובה טיפוסי (p50)'],
  net_rtt_p95: ['Slow latency (p95)', 'זמן תגובה איטי (p95)'],
  net_reconnects: ['WAN reconnects', 'התחברויות מחדש'],
  net_outages: ['Outages', 'ניתוקים'],
  net_outages_none: ['No outages.', 'לא היו ניתוקים.'],
  net_ongoing: ['ongoing', 'עדיין נמשך'],
  net_devices_h: ['Devices', 'מכשירים'],
  net_search: ['Search by name, tag, IP, MAC or vendor', 'חיפוש לפי שם, תגית, IP, MAC או יצרן'],
  net_f_online: ['Online', 'מחוברים'],
  net_f_new: ['New', 'חדשים'],
  net_f_random: ['Private address', 'כתובת פרטית'],
  net_col_name: ['Device', 'מכשיר'],
  net_col_ip: ['IP', 'IP'],
  net_col_kind: ['Type', 'סוג'],
  net_col_seen: ['Last seen', 'נראה לאחרונה'],
  net_col_state: ['State', 'מצב'],
  net_state_on: ['Online', 'מחובר'],
  net_state_off: ['Offline', 'לא מחובר'],
  net_new_badge: ['New', 'חדש'],
  net_no_match: ['No devices match.', 'אין מכשירים מתאימים.'],
  net_unnamed: ['Unnamed device', 'מכשיר ללא שם'],
  net_close: ['Close', 'סגירה'],
  net_mac: ['MAC address', 'כתובת MAC'],
  net_vendor: ['Vendor', 'יצרן'],
  net_first_seen: ['First seen', 'נראה לראשונה'],
  net_ports: ['Open ports', 'פורטים פתוחים'],
  net_ports_none: ['None found.', 'לא נמצאו.'],
  net_presence_24h: ['Presence, last 24 hours', 'נוכחות ב-24 השעות האחרונות'],
  net_presence_7d: ['Presence, last 7 days', 'נוכחות ב-7 הימים האחרונים'],
  net_presence_pct: ['Present {0}% of the time', 'נוכח {0}% מהזמן'],
  net_history_fail: ['The history could not be read.', 'לא ניתן לקרוא את ההיסטוריה.'],
  net_events_h: ['Events', 'אירועים'],
  net_events_none: ['No events.', 'אין אירועים.'],
  net_sev_info: ['Info', 'מידע'],
  net_sev_warning: ['Warning', 'אזהרה'],
  net_sev_critical: ['Critical', 'קריטי'],
  net_kind_router: ['Router / mesh', 'נתב / Mesh'],
  net_kind_pi: ['Raspberry Pi', 'מחשב Raspberry Pi'],
  net_kind_printer: ['Printer', 'מדפסת'],
  net_kind_console: ['Game console', 'קונסולה'],
  net_kind_phone: ['Phone', 'טלפון'],
  net_kind_computer: ['Computer', 'מחשב'],
  net_kind_tv: ['TV', 'טלוויזיה'],
  net_kind_appliance: ['Appliance', 'מכשיר חשמלי'],
  net_kind_iot: ['Smart device', 'מכשיר חכם'],
  net_kind_unknown: ['Unknown type', 'סוג לא ידוע'],
  net_ev_new_device: ['New device', 'מכשיר חדש'],
  net_ev_gateway_mac_changed: ['Router address changed', 'כתובת הנתב השתנתה'],
  net_ev_ip_conflict: ['IP address conflict', 'התנגשות כתובות IP'],
  net_ev_decoy_touch: ['Decoy was touched', 'נגיעה במלכודת'],
  net_ev_port_scan: ['Port scan', 'סריקת פורטים'],
  net_ev_internet_down: ['Internet down', 'האינטרנט נפל'],
  net_ev_internet_up: ['Internet back', 'האינטרנט חזר'],
  net_ev_latency_anomaly: ['Unusual latency', 'זמן תגובה חריג'],
  net_ev_wan_spike: ['Unusual traffic', 'תעבורה חריגה'],
  net_ev_wan_reconnect: ['Line reconnected', 'הקו התחבר מחדש'],
  net_ev_upnp_mapping_added: ['Port opened to the internet', 'נפתח פורט לאינטרנט'],
  net_ev_upnp_mapping_removed: ['Port closed', 'פורט נסגר'],
  net_ev_public_ip_changed: ['Public IP changed', 'כתובת ה-IP הציבורית השתנתה'],
  net_ev_new_open_port: ['New open port', 'פורט פתוח חדש'],
  net_ev_sensor_started: ['Monitor started', 'הניטור הופעל'],
  ...NETWORK_TEXTS,
  lang_aria: ['Switch language', 'החלפת שפה'],
  theme_aria: ['Switch light or dark theme', 'מעבר בין מצב בהיר לכהה'],
  live_on: ['Live', 'חי'],
  live_poll: ['Updating every 10 s', 'מתעדכן כל 10 שנ׳'],
  show_hidden: ['Hidden devices', 'מכשירים מוסתרים'],
  hidden_h: ['Hidden devices', 'מכשירים מוסתרים'],
  hidden_none: ['No hidden devices.', 'אין מכשירים מוסתרים.'],
  restore: ['Show again', 'הצגה מחדש'],
  brief_h: ['Home brief', 'סיכום הבית'],
  brief_meta: [
    'Worked out by Echo from live device state. Nothing is sent to an AI.',
    'מחושב על ידי Echo לפי מצב המכשירים. שום דבר לא נשלח ל-AI.',
  ],
  attn_h: ['Needs attention', 'דורש תשומת לב'],
  attn_ok: ['All good. Nothing needs you.', 'הכול תקין. אין מה לעשות.'],
  whole_aria: ['Home status', 'מצב הבית'],
  rooms_h: ['Rooms', 'חדרים'],
  act_h: ['Activity, last 24 hours', 'פעילות ב-24 השעות האחרונות'],
  act_none: ['Nothing happened in the last 24 hours.', 'לא קרה דבר ב-24 השעות האחרונות.'],
  ai_h: ['AI access', 'גישת AI'],
  ai_none: [
    'The AI assistant did nothing in the last 24 hours.',
    'עוזר ה-AI לא עשה דבר ב-24 השעות האחרונות.',
  ],
  ai_note: [
    'Cutting AI access needs a Home Assistant admin; follow the runbook. There is no switch here.',
    'ניתוק גישת AI דורש מנהל Home Assistant; יש לפעול לפי המדריך. אין כאן מתג.',
  ],
  rb_cut: ['Runbook: cut AI access', 'מדריך: ניתוק גישת AI'],
  rb_rotate: ['Runbook: rotate tokens', 'מדריך: החלפת אסימונים'],
  rb_setup: ['Setup runbook', 'מדריך התקנה'],
  health_h: ['Health', 'בריאות המערכת'],
  h_ok: ['Home Assistant is reachable', 'Home Assistant זמין'],
  h_down: ['Home Assistant is not reachable', 'Home Assistant אינו זמין'],
  h_refused: [
    'Home Assistant refused the access token of Echo. Replace the token (see the setup runbook).',
    'Home Assistant דחה את אסימון הגישה של Echo. יש להחליף את האסימון (ראו מדריך התקנה).',
  ],
  version: ['Version', 'גרסה'],
  backup_last: ['Last backup', 'גיבוי אחרון'],
  backup_next: ['Next backup', 'גיבוי הבא'],
  backup_state: ['Backup state', 'מצב הגיבוי'],
  unknown: ['Unknown', 'לא ידוע'],
  loading: ['Loading…', 'טוען…'],
  retry: ['Try again', 'נסה שוב'],
  no_devices: ['No devices were found in Home Assistant.', 'לא נמצאו מכשירים ב-Home Assistant.'],
  unreach_t: ['Home Assistant is not reachable', 'Home Assistant אינו זמין'],
  unreach_b: [
    'Devices cannot be read or changed right now. The rest of Echo is not affected.',
    'כרגע אי אפשר לקרוא או לשנות מכשירים. שאר Echo לא מושפע.',
  ],
  load_error: ['Could not load the devices.', 'לא ניתן לטעון את המכשירים.'],
  na_t: ["Home isn't available", 'הבית אינו זמין'],
  na_b: ["Home isn't turned on for this account.", 'הבית אינו מופעל עבור החשבון הזה.'],
  other_room: ['Other', 'אחר'],
  devices_n: ['{0} devices', '{0} מכשירים'],
  devices_1: ['1 device', 'מכשיר אחד'],
  /* whole-home strip */
  w_weather: ['Weather', 'מזג אוויר'],
  w_sunset: ['Sunset', 'שקיעה'],
  w_sunrise: ['Sunrise', 'זריחה'],
  w_inet: ['Internet', 'אינטרנט'],
  w_up: ['Up', 'תקין'],
  w_down: ['Down', 'מנותק'],
  w_cond_sunny: ['Sunny', 'שמשי'],
  w_cond_clear: ['Clear', 'בהיר'],
  w_cond_cloudy: ['Cloudy', 'מעונן'],
  w_cond_partlycloudy: ['Partly cloudy', 'מעונן חלקית'],
  w_cond_rainy: ['Rainy', 'גשום'],
  w_cond_fog: ['Fog', 'ערפל'],
  w_cond_windy: ['Windy', 'סוער'],
  /* tiles */
  s_off: ['Off', 'כבוי'],
  s_on: ['On', 'דלוק'],
  s_left: ['On · {0} min left', 'דלוק · עוד {0} דק׳'],
  s_playing: ['Playing · {0}', 'מנגן · {0}'],
  s_playing_plain: ['Playing', 'מנגן'],
  s_paused: ['Paused', 'מושהה'],
  s_idle: ['Idle', 'במנוחה'],
  s_unavail: ['Unavailable', 'לא זמין'],
  s_readonly: ['Read only', 'לקריאה בלבד'],
  s_pending: ['Working…', 'מבצע…'],
  s_hvac: ['{0} · {1}°', '{0} · {1}°'],
  v_docked: ['Docked · {0}%', 'בעגינה · {0}%'],
  v_cleaning: ['Cleaning · {0}%', 'מנקה · {0}%'],
  v_returning: ['Returning to dock · {0}%', 'חוזר לעגינה · {0}%'],
  v_paused: ['Paused · {0}%', 'מושהה · {0}%'],
  v_idle: ['Idle · {0}%', 'במנוחה · {0}%'],
  v_error: ['Error', 'שגיאה'],
  a_toggle: ['Turn {0} on or off', 'הפעלה או כיבוי: {0}'],
  a_playpause: ['Play or pause {0}', 'ניגון או השהיה: {0}'],
  a_start: ['Start cleaning: {0}', 'התחלת ניקוי: {0}'],
  a_pause: ['Pause {0}', 'השהיה: {0}'],
  a_dock: ['Send {0} to its dock', 'שליחת {0} לעגינה'],
  a_open: ['Open details of {0}', 'פתיחת פרטים: {0}'],
  /* sheet */
  close: ['Close', 'סגירה'],
  details: ['Details', 'פרטים'],
  details_n: ['Details ({0})', 'פרטים ({0})'],
  merged_n: ['Merged from {0} sources', 'אוחד מ-{0} מקורות'],
  sensors: ['Readings', 'מדידות'],
  t_on: ['Turn on', 'הדלקה'],
  t_off: ['Turn off', 'כיבוי'],
  quick: ['Turn on for', 'הדלקה ל'],
  min: ['{0} min', '{0} דק׳'],
  off_at: ['Off at {0}', 'יכבה ב-{0}'],
  power: ['Power', 'הספק'],
  current: ['Current', 'זרם'],
  last_hours: ['Last {0} hours', '{0} השעות האחרונות'],
  no_history: ['No history yet.', 'אין היסטוריה עדיין.'],
  np: ['Now playing', 'מתנגן עכשיו'],
  nothing_playing: ['Nothing is playing', 'שום דבר לא מנגן'],
  volume: ['Volume', 'עוצמה'],
  mute: ['Mute', 'השתקה'],
  unmute: ['Unmute', 'ביטול השתקה'],
  source: ['Input', 'מקור'],
  play: ['Play', 'ניגון'],
  pause: ['Pause', 'השהיה'],
  next_track: ['Next', 'הבא'],
  prev_track: ['Previous', 'הקודם'],
  remote: ['Remote', 'שלט'],
  c_up: ['Up', 'למעלה'],
  c_down: ['Down', 'למטה'],
  c_left: ['Left', 'שמאלה'],
  c_right: ['Right', 'ימינה'],
  c_select: ['OK', 'אישור'],
  c_back: ['Back', 'חזרה'],
  c_home: ['Home', 'בית'],
  c_menu: ['Menu', 'תפריט'],
  c_volume_up: ['Volume up', 'הגברת עוצמה'],
  c_volume_down: ['Volume down', 'הנמכת עוצמה'],
  c_mute: ['Mute', 'השתקה'],
  c_channel_up: ['Channel up', 'ערוץ הבא'],
  c_channel_down: ['Channel down', 'ערוץ קודם'],
  mode: ['Mode', 'מצב'],
  temperature: ['Temperature', 'טמפרטורה'],
  lower: ['Lower', 'הורדה'],
  raise: ['Raise', 'הגברה'],
  hvac_off: ['Off', 'כבוי'],
  hvac_cool: ['Cool', 'קירור'],
  hvac_heat: ['Heat', 'חימום'],
  hvac_auto: ['Auto', 'אוטומטי'],
  hvac_dry: ['Dry', 'ייבוש'],
  hvac_fan_only: ['Fan only', 'מאוורר בלבד'],
  hvac_heat_cool: ['Heat or cool', 'חימום או קירור'],
  brightness: ['Brightness', 'בהירות'],
  speed: ['Speed', 'מהירות'],
  battery: ['Battery', 'סוללה'],
  v_start: ['Start', 'התחלה'],
  v_dock: ['Return to dock', 'חזרה לעגינה'],
  status: ['Status', 'מצב'],
  v_charging: ['Charging', 'טעינה'],
  v_picked: ['picked number {0}', 'נבחר מספר {0}'],
  v_mode: ['Mode', 'מצב ניקוי'],
  v_progress: ['Cleaning progress', 'התקדמות הניקוי'],
  v_area: ['Cleaned area', 'שטח שנוקה'],
  v_time: ['Cleaning time', 'זמן ניקוי'],
  v_min: ['{0} min', '{0} דק׳'],
  v_washing: ['Washing the mop', 'שוטף את המטלית'],
  v_drying: ['Drying the mop', 'מייבש את המטלית'],
  v_dry_left: ['{0} min left', 'נותרו {0} דק׳'],
  v_ret_wash: ['Returning to wash', 'חוזר לשטיפה'],
  v_ret_dock: ['Returning to the dock', 'חוזר לעגינה'],
  v_base_h: ['Base station', 'תחנת בסיס'],
  v_clean_tank: ['Clean water tank', 'מיכל מים נקיים'],
  v_dirty_tank: ['Dirty water tank', 'מיכל מים מלוכלכים'],
  v_detergent: ['Detergent', 'חומר ניקוי'],
  v_dust_bag: ['Dust bag', 'שקית אבק'],
  v_auto_empty: ['Auto-empty', 'ריקון אוטומטי'],
  v_mop_pad: ['Mop pad', 'מטלית'],
  v_wash_base: ['Self-wash base', 'בסיס שטיפה עצמית'],
  v_drainage: ['Drainage', 'ניקוז'],
  v_station_drainage: ['Station drainage', 'ניקוז התחנה'],
  v_hot_water: ['Hot water', 'מים חמים'],
  v_water_warning: ['Water warning', 'אזהרת מים'],
  v_tone_ok: ['OK', 'תקין'],
  v_tone_warn: ['Needs attention', 'דורש תשומת לב'],
  v_rooms_h: ['Rooms to clean', 'חדרים לניקוי'],
  v_map_name: ['Map: {0}', 'מפה: {0}'],
  v_no_rooms: ['The vacuum reports no rooms.', 'השואב לא מדווח על חדרים.'],
  v_clean_one: ['Clean 1 room', 'ניקוי חדר אחד'],
  v_clean_n: ['Clean {0} rooms', 'ניקוי {0} חדרים'],
  v_order_hint: ['Rooms are cleaned in the order you tap them.', 'החדרים מנוקים לפי סדר הבחירה.'],
  v_start_all: ['Start whole home', 'ניקוי כל הבית'],
  v_locate: ['Locate', 'איתור'],
  v_map_h: ['Map', 'מפה'],
  v_map_alt: ['Map of the home, drawn by the vacuum', 'מפת הבית כפי שהשואב מצייר אותה'],
  v_map_fail: ['The map is not available.', 'המפה אינה זמינה.'],
  v_t_clean_pr: ['Cleaning · {0}% · {1}', 'מנקה · {0}% · {1}'],
  v_t_clean_p: ['Cleaning · {0}%', 'מנקה · {0}%'],
  v_t_clean_r: ['Cleaning · {0}', 'מנקה · {0}'],
  v_t_error: ['Error: {0}', 'שגיאה: {0}'],
  vs_segment_cleaning: ['Cleaning rooms', 'מנקה חדרים'],
  vs_zone_cleaning: ['Cleaning a zone', 'מנקה אזור'],
  vs_installed: ['Installed', 'מותקן'],
  vs_not_installed: ['Not installed', 'לא מותקן'],
  vs_idle: ['Idle', 'במנוחה'],
  vs_enabled: ['Enabled', 'פעיל'],
  vs_disabled: ['Disabled', 'כבוי'],
  vs_completed: ['Completed', 'הושלם'],
  vs_charging: ['Charging', 'בטעינה'],
  vs_charging_completed: ['Fully charged', 'טעון במלואו'],
  vs_not_charging: ['Not charging', 'לא בטעינה'],
  vs_no_error: ['No error', 'אין שגיאה'],
  vs_sleeping: ['Sleeping', 'במצב שינה'],
  vs_paused: ['Paused', 'מושהה'],
  vs_cleaning: ['Cleaning', 'מנקה'],
  vs_returning: ['Returning', 'חוזר'],
  vs_docked: ['Docked', 'בעגינה'],
  vs_washing: ['Washing', 'שוטף'],
  vs_drying: ['Drying', 'מייבש'],
  vs_emptying: ['Emptying', 'מרוקן'],
  vs_standby: ['Standby', 'המתנה'],
  vs_full: ['Full', 'מלא'],
  vs_low: ['Low', 'נמוך'],
  vs_error: ['Error', 'שגיאה'],
  vs_on: ['On', 'פעיל'],
  vs_off: ['Off', 'כבוי'],
  vs_wet: ['Wet', 'רטוב'],
  vs_moist: ['Moist', 'לח'],
  vs_slightly_dry: ['Slightly dry', 'יבש חלקית'],
  vs_quiet: ['Quiet', 'שקט'],
  vs_standard: ['Standard', 'רגיל'],
  vs_strong: ['Strong', 'חזק'],
  vs_turbo: ['Turbo', 'טורבו'],
  vs_sweeping: ['Sweeping', 'טאטוא'],
  vs_mopping: ['Mopping', 'שטיפה'],
  vs_sweeping_and_mopping: ['Sweeping and mopping', 'טאטוא ושטיפה'],
  vs_no_warning: ['No warning', 'אין אזהרה'],
  tone_low: ['Low', 'נמוך'],
  /* the Owner's choices */
  mine_h: ['Your choices', 'ההגדרות שלכם'],
  rename: ['Name', 'שם'],
  rename_save: ['Save name', 'שמירת שם'],
  room_label: ['Room', 'חדר'],
  room_new: ['New room…', 'חדר חדש…'],
  room_new_ph: ['Room name', 'שם החדר'],
  move_save: ['Move', 'העברה'],
  hide: ['Hide this device', 'הסתרת המכשיר'],
  merge_h: ['Merge with another device', 'איחוד עם מכשיר אחר'],
  merge_pick: ['Device to merge in', 'מכשיר לאיחוד'],
  merge_do: ['Merge', 'איחוד'],
  unmerge: ['Split the merged device', 'פיצול המכשיר המאוחד'],
  order_h: ['Order in the room', 'סדר בחדר'],
  move_up: ['Move earlier', 'הקדמה'],
  move_down: ['Move later', 'דחייה'],
  drag_hint: ['Drag a tile to reorder it', 'גררו אריח כדי לשנות סדר'],
  control_h: ['Control from Echo', 'שליטה מ-Echo'],
  control_off_note: [
    'Read only. Turn on control to use this device from Echo.',
    'לקריאה בלבד. הפעילו שליטה כדי להשתמש במכשיר מ-Echo.',
  ],
  control_on_note: ['Echo can switch this device.', 'Echo יכול להפעיל ולכבות את המכשיר.'],
  control_switch: ['Turn on control', 'הפעלת שליטה'],
  control_confirm_t: ['Turn on control?', 'להפעיל שליטה?'],
  control_confirm_b: [
    'Echo will be able to switch {0} on and off. Check what is plugged into it first.',
    'Echo יוכל להדליק ולכבות את {0}. כדאי לבדוק קודם מה מחובר אליו.',
  ],
  confirm: ['Confirm', 'אישור'],
  cancel: ['Cancel', 'ביטול'],
  /* toasts */
  err_not_allowed: ['Not allowed', 'לא מותר'],
  err_unreachable: ["Home Assistant isn't reachable", 'Home Assistant אינו זמין'],
  err_wait: ['Wait a moment', 'המתינו רגע'],
  err_generic: ['Something went wrong. Try again.', 'משהו השתבש. נסו שוב.'],
  err_prefs: ['Could not save your choice', 'לא ניתן היה לשמור את הבחירה'],
  saved: ['Saved', 'נשמר'],
  /* activity actors */
  actor_owner: ['Owner', 'בעלים'],
  actor_ai: ['AI', 'AI'],
  actor_echo: ['Echo', 'Echo'],
  actor_automation: ['Automation', 'אוטומציה'],
  actor_device: ['Device', 'מכשיר'],
  actor_unknown: ['Unknown', 'לא ידוע'],
  /* the brief */
  b_off: ['Everything is off.', 'הכול כבוי.'],
  b_heater: ['{0} is on, {1} min left.', '{0} דלוק, עוד {1} דקות.'],
  b_heater_plain: ['{0} is on.', '{0} דלוק.'],
  b_playing: ['{0} is playing {1}.', '{0} מנגן {1}.'],
  b_on: ['{0} is on.', '{0} דלוק.'],
  b_many: ['Several things are on: {0}.', 'כמה דברים דולקים: {0}.'],
  b_ran: ['{0} ran {1} min today.', '{0} פעל היום {1} דקות.'],
  /* attention */
  at_unavail: ['{0} unavailable for {1} min', '{0} לא זמין כבר {1} דק׳'],
  at_heater: ['{0} on · {1} min left', '{0} דלוק · עוד {1} דק׳'],
  at_heater_plain: ['{0} is on', '{0} דלוק'],
  at_cons: ['{0}: {1} {2}%', '{0}: {1} {2}%'],
  at_inet: ['Internet is down', 'האינטרנט מנותק'],
  at_vac: ['{0} has an error: {1}', 'ל-{0} יש תקלה: {1}'],
  at_vac_plain: ['{0} has an error', 'ל-{0} יש תקלה'],
  at_backup: ['Last backup is {0} h old', 'הגיבוי האחרון בן {0} שעות'],
} as const satisfies Record<string, readonly [string, string]>;

/** A key of the text table */
export type HomeKey = keyof typeof L;

/** Every key with both texts, for the completeness test */
export const HOME_TEXTS: Readonly<Record<string, readonly [string, string]>> = L;

/**
 * Fills {0}, {1} ... of a text.
 * @param text - Text with placeholders
 * @param args - Values
 * @returns The filled text
 */
const fill = (text: string, args: (string | number)[]): string =>
  text.replace(/\{(\d)\}/g, (_m, i: string) => String(args[Number(i)] ?? ''));

/**
 * A text in a language.
 * @param lang - Language
 * @param key - Text key
 * @param args - Values for {0}, {1} ...
 * @returns The text
 */
export const tr = (lang: HomeLang, key: HomeKey, ...args: (string | number)[]): string =>
  fill(L[key][lang === 'he' ? 1 : 0], args);

/** Looks a text up in the language bound to it */
export type Translate = (key: HomeKey, ...args: (string | number)[]) => string;

/**
 * A translate function for a language.
 * @param lang - Language
 * @returns Function with the language bound
 */
export const translator =
  (lang: HomeLang): Translate =>
  (key, ...args) =>
    tr(lang, key, ...args);

/**
 * The browser's language as a Home language.
 * @returns Hebrew when the browser language is Hebrew, English otherwise
 */
export const browserLang = (): HomeLang => {
  const lang = typeof navigator !== 'undefined' ? (navigator.language ?? '') : '';
  return /^(he|iw)\b/i.test(lang) ? 'he' : 'en';
};

/**
 * Text direction of a language.
 * @param lang - Language
 * @returns "rtl" for Hebrew
 */
export const dirOf = (lang: HomeLang): 'rtl' | 'ltr' => (lang === 'he' ? 'rtl' : 'ltr');

/**
 * Text of a room name: the backend's "Other" is shown in the language.
 * @param t - Translate
 * @param room - Room name from the API
 * @returns Text to show
 */
export const roomLabel = (t: Translate, room: string): string =>
  room === 'Other' || room === '' ? t('other_room') : room;

/** Weather conditions that have a text */
const CONDITIONS = new Set(['sunny', 'clear', 'cloudy', 'partlycloudy', 'rainy', 'fog', 'windy']);

/**
 * Text of a weather condition.
 * @param t - Translate
 * @param condition - Home Assistant weather state
 * @returns Translated text, or the state itself when it is not known
 */
export const conditionLabel = (t: Translate, condition: string): string => {
  const flat = condition.replace(/[^a-z]/g, '');
  return CONDITIONS.has(flat) ? t(`w_cond_${flat}` as HomeKey) : condition;
};

/** Vacuum and base-station values that have a text (the key is the value in lower case with underscores) */
const VAC_VALUES = new Set([
  'segment_cleaning',
  'zone_cleaning',
  'installed',
  'not_installed',
  'idle',
  'enabled',
  'disabled',
  'completed',
  'charging',
  'charging_completed',
  'not_charging',
  'no_error',
  'sleeping',
  'paused',
  'cleaning',
  'returning',
  'docked',
  'washing',
  'drying',
  'emptying',
  'standby',
  'full',
  'low',
  'error',
  'on',
  'off',
  'wet',
  'moist',
  'slightly_dry',
  'quiet',
  'standard',
  'strong',
  'turbo',
  'sweeping',
  'mopping',
  'sweeping_and_mopping',
  'no_warning',
]);

/**
 * Text of a vacuum or base-station value ("Not installed", "charging_completed").
 * @param t - Translate
 * @param value - Home Assistant's value
 * @returns Translated text, or the value itself when it is not known (show it with dir="auto")
 */
export const vacuumValueLabel = (t: Translate, value: string): string => {
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return VAC_VALUES.has(key) ? t(`vs_${key}` as HomeKey) : value;
};

/** HVAC modes that have a text */
const HVAC = new Set(['off', 'cool', 'heat', 'auto', 'dry', 'fan_only', 'heat_cool']);

/**
 * Text of an HVAC mode.
 * @param t - Translate
 * @param mode - Mode name
 * @returns Translated text, or the mode itself when it is not known
 */
export const hvacLabel = (t: Translate, mode: string): string =>
  HVAC.has(mode) ? t(`hvac_${mode}` as HomeKey) : mode;

/**
 * A list as a sentence part ("A, B and C").
 * @param lang - Language
 * @param items - Items
 * @returns Joined text
 */
export const listText = (lang: HomeLang, items: string[]): string => {
  const ListFormat = (
    Intl as unknown as {
      ListFormat?: new (
        locale: string,
        options: { style: string; type: string },
      ) => { format: (list: string[]) => string };
    }
  ).ListFormat;
  return ListFormat
    ? new ListFormat(lang === 'he' ? 'he' : 'en', { style: 'long', type: 'conjunction' }).format(
        items,
      )
    : items.join(', ');
};

/**
 * One brief sentence as text.
 * @param t - Translate
 * @param lang - Language
 * @param s - The sentence
 * @returns Text
 */
export const briefText = (t: Translate, lang: HomeLang, s: BriefSentence): string => {
  switch (s.kind) {
    case 'allOff':
      return t('b_off');
    case 'heaterOn':
      return s.minutesLeft === null
        ? t('b_heater_plain', s.device)
        : t('b_heater', s.device, s.minutesLeft);
    case 'playing':
      return t('b_playing', s.device, s.title);
    case 'deviceOn':
      return t('b_on', s.device);
    case 'manyOn':
      return t('b_many', listText(lang, s.devices));
    case 'heaterRan':
      return t('b_ran', s.device, s.minutes);
  }
};

/**
 * One attention item as text.
 * @param t - Translate
 * @param a - The item
 * @returns Text
 */
export const attentionText = (t: Translate, a: AttentionItem): string => {
  switch (a.kind) {
    case 'unavailable':
      return t('at_unavail', a.device, a.minutes);
    case 'heater':
      return a.minutesLeft === null
        ? t('at_heater_plain', a.device)
        : t('at_heater', a.device, a.minutesLeft);
    case 'consumable':
      return t('at_cons', a.device, a.item, a.percent);
    case 'internet':
      return t('at_inet');
    case 'vacuum':
      return a.error ? t('at_vac', a.device, a.error) : t('at_vac_plain', a.device);
    case 'backup':
      return t('at_backup', a.hours ?? 0);
  }
};

/** Runbook: cutting AI access and rotating tokens (story 23.6, AD-57) */
export const RUNBOOK_AI_URL =
  'https://github.com/mayafit/raspberry_deployment/blob/main/apps/home-assistant/README.md#8-ai-access-mcp-server-and-the-ai-assistant-user-story-236-ad-57';

/** Runbook: Home Assistant setup */
export const RUNBOOK_SETUP_URL =
  'https://github.com/mayafit/raspberry_deployment/blob/main/apps/home-assistant/README.md';
