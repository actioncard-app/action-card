// Android (Google Play) wording for strings that name Apple, the App Store, the Apple ID or the iPhone.
// The iOS and web strings are never changed: on every platform except Android the original string is returned as is.
// On Android the Apple/iPhone words are swapped for Google Play / phone wording in each of the 18 interface languages,
// keeping the rest of each translated sentence. The swaps are machine-made wording and need native review, like the
// other non-English interface strings.
import { Capacitor } from '@capacitor/core';

export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

type Pair = readonly [from: string, to: string];

/** Applied to the Android-rewritten strings (most specific phrases first). */
const COMMON: readonly Pair[] = [
  // German: "Account" (masculine) -> "Konto" (neuter), so the article changes too
  ['Ihren Apple-ID-Account', 'Ihr Google-Play-Konto'],
  ['diese Apple-ID', 'dieses Google-Play-Konto'],
  ['Apple-ID-Account', 'Google-Play-Konto'],
  ['Apple-ID', 'Google-Play-Konto'],
  // English / languages that keep the English words
  ['Apple ID account', 'Google Play account'],
  ['this Apple ID', 'this Google Play account'],
  ['Apple ID account', 'Google Play account'],
  // Turkish
  ['Apple Kimliği hesabınızdan', 'Google Play hesabınızdan'],
  ['Bu Apple Kimliği için', 'Bu Google Play hesabı için'],
  ['Apple Kimliği', 'Google Play hesabı'],
  // French
  ['cet identifiant Apple', 'ce compte Google Play'],
  ['identifiant Apple', 'compte Google Play'],
  // Italian
  ['questo ID Apple', 'questo account Google Play'],
  ['ID Apple', 'account Google Play'],
  // Portuguese
  ['este ID Apple', 'esta conta Google Play'],
  // Arabic
  ['لمعرّف Apple هذا', 'لحساب Google Play هذا'],
  ['معرّف Apple', 'حساب Google Play'],
  // Polish / Russian / Ukrainian / Persian / Romanian / Vietnamese / Chinese / Tagalog / Hindi / Urdu
  ['dla tego Apple ID', 'dla tego konta Google Play'],
  ['Для этого Apple ID', 'Для этого аккаунта Google Play'],
  ['Для цього Apple ID', 'Для цього облікового запису Google Play'],
  ['برای این Apple ID', 'برای این حساب Google Play'],
  ['pentru acest Apple ID', 'pentru acest cont Google Play'],
  ['cho Apple ID này', 'cho tài khoản Google Play này'],
  ['此 Apple ID', '此 Google Play 账户'],
  ['para sa Apple ID na ito', 'para sa Google Play account na ito'],
  ['इस Apple ID के लिए', 'इस Google Play खाते के लिए'],
  ['اس Apple ID کے لیے', 'اس Google Play اکاؤنٹ کے لیے'],
  ['Apple ID', 'Google Play'],
  // store name, with the article that belonged to "App Store"
  ['shown by the App Store', 'shown by Google Play'],
  ['par l’App Store', 'par Google Play'],
  ['el App Store', 'Google Play'],
  ['dall’App Store', 'da Google Play'],
  ['pela App Store', 'pelo Google Play'],
  ['App Store', 'Google Play'],
  // who handles purchases
  ['handled by Apple', 'handled by Google Play'],
  ['von Apple abgewickelt', 'von Google Play abgewickelt'],
  ['gérés par Apple', 'gérés par Google Play'],
  ['gestiona Apple', 'gestiona Google Play'],
  ['gestiti da Apple', 'gestiti da Google Play'],
  ['tratadas pela Apple', 'tratadas pelo Google Play'],
  ['Apple tarafından', 'Google Play tarafından'],
  ['تتولى Apple', 'يتولى Google Play'],
  ['obsługuje Apple', 'obsługuje Google Play'],
  ['обрабатывает Apple', 'обрабатывает Google Play'],
  ['обробляє Apple', 'обробляє Google Play'],
  ['را Apple انجام', 'را Google Play انجام'],
  ['gestionate de Apple', 'gestionate de Google Play'],
  ['do Apple xử lý', 'do Google Play xử lý'],
  ['由 Apple 处理', '由 Google Play 处理'],
  ['Apple ang humahawak', 'Google Play ang humahawak'],
  ['Apple संभालता', 'Google Play संभालता'],
  ['Apple سنبھالتا', 'Google Play سنبھالتا'],
  // "iPhone voice" in the free-version note
  ['iPhone-Stimme', 'Stimme des Telefons'],
  ['iPhone voice', 'phone voice'],
  ['voix de l’iPhone', 'voix du téléphone'],
  ['voz del iPhone', 'voz del teléfono'],
  ['voce dell’iPhone', 'voce del telefono'],
  ['voz do iPhone', 'voz do telemóvel'],
  ['iPhone sesiyle', 'telefonun sesiyle'],
  ['بصوت iPhone', 'بصوت الهاتف'],
  ['głosem iPhone’a', 'głosem telefonu'],
  ['голосом iPhone', 'голосом телефона'],
  ['ба صدای iPhone', 'با صدای گوشی'],
  ['با صدای iPhone', 'با صدای گوشی'],
  ['cu vocea iPhone', 'cu vocea telefonului'],
  ['bằng giọng iPhone', 'bằng giọng điện thoại'],
  ['用 iPhone 声音朗读', '用手机声音朗读'],
  ['boses ng iPhone', 'boses ng telepono'],
  ['iPhone की आवाज़', 'फ़ोन की आवाज़'],
  ['iPhone کی آواز', 'فون کی آواز'],
  // "this iPhone" in the Settings privacy notes
  ['neste iPhone', 'neste telemóvel'],
  ['diesem iPhone', 'diesem Telefon'],
  ['cet iPhone', 'ce téléphone'],
  ['este iPhone', 'este teléfono'],
  ['questo iPhone', 'questo telefono'],
  ["bu iPhone'da", 'bu telefonda'],
  ['هذا الـ iPhone', 'هذا الهاتف'],
  ['tym iPhonie', 'tym telefonie'],
  ['этом iPhone', 'этом телефоне'],
  ['цьому iPhone', 'цьому телефоні'],
  [' همین iPhone', ' همین گوشی'],
  ['همین iPhone', 'همین گوشی'],
  ['این iPhone', 'این گوشی'],
  ['acest iPhone', 'acest telefon'],
  ['iPhone này', 'điện thoại này'],
  ['这部 iPhone 上', '这部手机上'],
  ['这部 iPhone', '这部手机'],
  ['iPhone na ito', 'teleponong ito'],
  ['इसी iPhone', 'इसी फ़ोन'],
  ['इस iPhone', 'इस फ़ोन'],
  ['اسی iPhone', 'اسی فون'],
  ['اس iPhone', 'اس فون'],
  ['this iPhone', 'this phone'],
  // "the iPhone app"
  ['iPhone-App', 'Android-App'],
  ['l’app iPhone', 'l’app Android'],
  ['app de iPhone', 'app de Android'],
  ['app per iPhone', 'app per Android'],
  ['app para iPhone', 'app para Android'],
  ['iPhone uygulamasında', 'Android uygulamasında'],
  ['تطبيق iPhone', 'تطبيق Android'],
  ['aplikacji na iPhone’a', 'aplikacji na Androida'],
  ['приложении для iPhone', 'приложении для Android'],
  ['застосунку для iPhone', 'застосунку для Android'],
  ['برنامه‌ی آیفون', 'برنامه‌ی اندروید'],
  ['aplicația pentru iPhone', 'aplicația pentru Android'],
  ['ứng dụng iPhone', 'ứng dụng Android'],
  ['iPhone 应用', 'Android 应用'],
  ['iPhone app', 'Android app'],
  ['iPhone ऐप', 'Android ऐप'],
  ['iPhone ایپ', 'Android ایپ'],
  // backup locations
  ['iCloud 云盘', 'Google Drive'],
  ['iCloud Drive', 'Google Drive'],
];

/** iPhone Settings path "Settings > [your name] > Subscriptions" -> "Google Play › Subscriptions" (per language). */
const MANAGE_PATH: readonly Pair[] = [
  ['Settings > [your name] > Subscriptions', 'Google Play › Subscriptions'],
  ['Einstellungen > [Ihr Name] > Abonnements', 'Google Play › Abonnements'],
  ['Réglages > [votre nom] > Abonnements', 'Google Play › Abonnements'],
  ['Ajustes > [tu nombre] > Suscripciones', 'Google Play › Suscripciones'],
  ['Impostazioni > [il tuo nome] > Abbonamenti', 'Google Play › Abbonamenti'],
  ['Definições > [o seu nome] > Assinaturas', 'Google Play › Assinaturas'],
  ['Ayarlar > [adınız] > Abonelikler', 'Google Play › Abonelikler'],
  ['الإعدادات > [اسمك] > الاشتراكات', 'Google Play › الاشتراكات'],
  ['Ustawienia > [Twoje imię] > Subskrypcje', 'Google Play › Subskrypcje'],
  ['Настройки > [ваше имя] > Подписки', 'Google Play › Подписки'],
  ['Параметри > [ваше ім’я] > Підписки', 'Google Play › Підписки'],
  ['تنظیمات > [نام شما] > اشتراک‌ها', 'Google Play › اشتراک‌ها'],
  ['Configurări > [numele dvs.] > Abonamente', 'Google Play › Abonamente'],
  ['Cài đặt > [tên bạn] > Đăng ký', 'Google Play › Đăng ký'],
  ['设置 > [您的姓名] > 订阅', 'Google Play › 订阅'],
  ['Settings > [pangalan mo] > Subscriptions', 'Google Play › Subscriptions'],
  ['सेटिंग्स > [आपका नाम] > सदस्यताएँ', 'Google Play › सदस्यताएँ'],
  ['سیٹنگز > [آپ کا نام] > سبسکرپشنز', 'Google Play › سبسکرپشنز'],
];

/** Keys whose text is rewritten on Android. Everything else is returned unchanged. */
export const ANDROID_COPY_KEYS: ReadonlySet<string> = new Set([
  'pro_renew_terms', 'pro_renew_terms_year', 'pro_trial_terms', 'pro_trial_terms_year',
  'pro_price_store', 'pro_price_store_year', 'pro_manage_how', 'pro_terms',
  'pro_restored_none', 'pro_restored_none_sub', 'pro_privacy',
  'core_free_note', 'privacy_2_app', 'privacy_3_app', 'privacy_read_langs',
  'pro_f_backup', 'backup_help', 'backup_help_noai',
]);

function apply(s: string, pairs: readonly Pair[]): string {
  for (const [from, to] of pairs) s = s.split(from).join(to);
  return s;
}

/** Returns the Android wording for a key on Android; the original string on iOS and the web. */
export function platformCopy(key: string, s: string, lang = 'en'): string {
  if (!isAndroidApp() || !ANDROID_COPY_KEYS.has(key)) return s;
  if (key === 'pro_manage_how') s = apply(s, MANAGE_PATH);
  if (key === 'pro_terms') s = s.replace(/\s*\((?:EULA|CLUF)\)/, '');
  s = apply(s, COMMON);
  // Spanish and Portuguese both say "este Apple ID"; pick the right word for "account".
  if (lang === 'en') s = s.split('this Google Play.').join('this Google Play account.');
  if (lang === 'es') s = s.split('este Google Play.').join('esta cuenta de Google Play.');
  if (lang === 'pt') s = s.split('este Google Play.').join('esta conta Google Play.').split('este account Google Play').join('esta conta Google Play');
  return s.replace(/Google Play 账户 (?=\S)/g, 'Google Play 账户');
}
