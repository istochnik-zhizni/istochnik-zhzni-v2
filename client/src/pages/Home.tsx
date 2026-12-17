import { FormEvent, type ElementType, useEffect, useMemo, useRef, useState } from "react";
import logoImage from "@/assets/Logo-pg.png";
import AboutGallery from "@/components/AboutGallery";
import AboutGalleryAdmin from "@/components/AboutGalleryAdmin";
import PhotoLightbox from "@/components/PhotoLightbox";
import WaterPointPhotosAdmin from "@/components/WaterPointPhotosAdmin";
import { NO_POINT_PHOTOS, readWaterPointPhotos, waterPointPhotoKey, type WaterPointPhotoKey, type WaterPointPhotos } from "@/lib/waterPointPhotos";
import { compressPhoto, uploadPhoto } from "@/lib/sitePhotos";
import { addCartProduct, changeCartQuantity, containerSummary, minimumQuantity, prepareWaterOrder, PROMO_HINT, repeatCart, type ContainerChoice } from "@/lib/waterOrder";
import "@/components/WaterOrder.css";
import "@/components/AdminOrderAlerts.css";
import { adminOrderNotification, adminOrderPhoneHref, createAdminOrderTracker, parseAdminOrderId, readAdminAlertPreference, saveAdminAlertPreference } from "@/lib/adminOrderAlerts";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  Copy,
  Clock3,
  CreditCard,
  Droplets,
  Download,
  ExternalLink,
  Facebook,
  FileText,
  Filter,
  FlaskConical,
  Hand,
  HeartHandshake,
  Instagram,
  MapPin,
  Menu,
  Minus,
  Navigation,
  PackageCheck,
  Phone,
  Plus,
  Settings2,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  WalletCards,
  Volume2,
  Waves,
  X,
  Zap,
  MessageCircle,
} from "lucide-react";
import { PartnerStoresAdminPanel, PartnerStoresPublicSection } from "@/components/PartnerStores";

type Product = {
  id: string;
  title: string;
  description: string;
  price: number;
  priceText?: string;
  unit: string;
  tag?: string;
  photoUrl?: string;
  photoUrls?: string[];
  inStock?: boolean;
  icon: ElementType;
  tone: string;
};

type CartItem = Product & { quantity: number };

type WaterPoint = {
  id: number;
  address: string;
  landmark: string;
  top: string;
  left: string;
  hours: string;
  latitude: number;
  longitude: number;
};

type MaintenanceRow = {
  pointId: number;
  point: string;
  type: string;
  lastDate: string;
  cartridgesDate: string;
  membraneDate: string;
  sanitationDate: string;
  status: string;
};

type IncomingOrder = {
  id: number;
  type: string;
  customerName?: string;
  phone?: string;
  address?: string;
  organization?: string;
  city?: string;
  items?: Array<{ title?: string; quantity?: number; price?: number }>;
  comment?: string;
  total: number;
  status: "Новый" | "Принят" | "Отправлен" | "Выполнен";
  trackingToken?: string;
  createdAt: string;
};
type CustomerProfile = { name: string; phone: string; address: string };
type ActiveOrder = IncomingOrder & { trackingToken: string };
type ReviewModerationStatus = "На проверке" | "Опубликован" | "Скрыт";
type SiteReview = { id: number; rating: number; text: string; createdAt: string; status?: ReviewModerationStatus; orderId?: number | null; customerName?: string | null };

type SiteVisitStats = {
  todayViews: number;
  todayUnique: number;
  totalViews: number;
};

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type MetaPixel = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[][]; push?: (...args: unknown[]) => void; loaded?: boolean; version?: string };
const initializedMetaPixels = new Set<string>();
function initializeMetaPixel(pixelId: string) {
  const id = pixelId.trim();
  if (!/^\d{5,20}$/.test(id)) return;
  const target = window as Window & { fbq?: MetaPixel; _fbq?: MetaPixel };
  if (!target.fbq) {
    const fbq = ((...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue?.push(args);
    }) as MetaPixel;
    fbq.queue = [];
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    target.fbq = fbq;
    target._fbq = fbq;
    if (!document.querySelector('script[data-meta-pixel="true"]')) {
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      script.dataset.metaPixel = "true";
      document.head.appendChild(script);
    }
  }
  if (!initializedMetaPixels.has(id)) {
    target.fbq?.("init", id);
    target.fbq?.("track", "PageView");
    initializedMetaPixels.add(id);
  }
}
function trackMetaLead(pixelId: string) {
  if (!/^\d{5,20}$/.test(pixelId.trim())) return;
  initializeMetaPixel(pixelId);
  const target = window as Window & { fbq?: MetaPixel };
  target.fbq?.("track", "Lead");
}

type Category = {
  id: string;
  title: string;
  subtitle: string;
  icon: ElementType;
  tone: string;
  products: Product[];
};

const makeProduct = (id: string, title: string, description: string, price: number, icon: ElementType, tone = "product-blue"): Product => ({ id, title, description, price, unit: "за штуку", icon, tone });
const inquiryProduct = (id: string, title: string, description: string, icon: ElementType, tone = "product-blue"): Product => ({ id, title, description, price: 0, priceText: "Уточнить наличие", unit: "под заказ", icon, tone });

const professionalProducts: Product[] = [inquiryProduct("professional-request", "Уточнить наличие и расчет", "Оставьте заявку — рассчитаем систему под тип объекта.", FlaskConical)];

const categories: Category[] = [
  { id: "delivery-water", title: "Доставка воды 19 л по Рыбнице", subtitle: "От 30 руб. при обмене тары • Акция от 3 бутылей", icon: Droplets, tone: "category-featured", products: [
    makeProduct("water-35", "Вода 19 л с доставкой", "Обмен тары, заказ 1–2 бутыли.", 35, Droplets),
    makeProduct("water-30", "Акция! Вода 19 л с доставкой", "Обмен тары, от 3 бутылей на один адрес.", 30, Droplets),
    makeProduct("water-first", "Первый заказ: вода 19 л + новая бутыль", "Если нет своей тары на обмен; последующие заказы — по 35 или 30 руб.", 235, PackageCheck),
  ]},
  { id: "pet", title: "Пустая тара", subtitle: "Бутыли 19 л и баклажки ПЭТ • От 9,5 руб.", icon: Droplets, tone: "category-sky", products: [
    makeProduct("bottle-handle", "Бутыль 19 л с ручкой (новая)", "Новая тара для удобной переноски.", 230, PackageCheck),
    makeProduct("bottle-no-handle", "Бутыль 19 л без ручки (новая)", "Новая поликарбонатная тара.", 200, Droplets),
    makeProduct("bottle-returnable", "Бутыль 19 л вторичная (оборотная)", "Оборотная тара для повторного использования.", 120, Droplets),
    makeProduct("pet-5", "Баклажка 5 л", "Удобный формат для дома и дороги.", 9.5, Droplets),
    inquiryProduct("pet-15", "Баклажка 1,5 л", "Позиция для добавления фото и цены через админ-панель.", Droplets),
    inquiryProduct("pet-6", "Баклажка 6 л", "Позиция для добавления фото и цены через админ-панель.", Droplets),
    inquiryProduct("pet-9", "Баклажка 9 л", "Позиция для добавления фото и цены через админ-панель.", Droplets),
  ]},
  { id: "pumps", title: "Помпы для воды", subtitle: "Механические и электрические • От 110 руб.", icon: Zap, tone: "category-lilac", products: [
    makeProduct("pump-1", "Помпа механическая (модель 1)", "Надёжная подача воды для дома.", 110, Hand),
    makeProduct("pump-2", "Помпа механическая (модель 2)", "Удобная механическая модель.", 120, Hand),
    makeProduct("pump-electric", "Помпа электрическая", "Подача воды одним касанием.", 130, Zap),
  ]},
  { id: "handles-caps", title: "Ручки для переноски и крышки", subtitle: "Аксессуары для бутылей • От 10 руб.", icon: ShoppingBag, tone: "category-peach", products: [
    makeProduct("cap-reusable", "Крышка многоразовая для бутыли 19 л", "Гигиеничная крышка для ежедневного использования.", 10, ShoppingBag),
    makeProduct("carry-handle", "Ручка-переноска для бутыли 19 л", "Чтобы 19 литров было удобно донести.", 60, ShoppingBag),
  ]},
  { id: "coolers", title: "Кулеры для воды", subtitle: "Напольные и настольные • Под заказ", icon: Zap, tone: "category-blue", products: [
    inquiryProduct("cooler-request", "Уточнить наличие и модели", "Оставьте контакты — подберём кулер для дома или офиса.", Zap),
  ]},
  { id: "tea-coffee-ware", title: "Чайники, термосы, кофеварки и турки", subtitle: "Посуда для воды, чая и кофе • От 80 руб.", icon: ShoppingBag, tone: "category-sand", products: [
    makeProduct("floria-turk", "Турка (кофейник) Floria ZLN0650, 450 мл", "Нержавеющая сталь.", 80, ShoppingBag),
    makeProduct("glass-teapot-black", "Заварочный чайник стеклянный с черной крышкой и ситечком", "Для листового чая.", 120, ShoppingBag),
    makeProduct("floria-geyser", "Кофеварка гейзерная Floria ZLN2485, 3 чашки", "Алюминиевая, 150 мл.", 140, ShoppingBag),
    makeProduct("daydays-thermos", "Термос Daydays Vacuum Flask", "Серо-оранжевый вакуумный термос.", 140, ShoppingBag),
    makeProduct("zilan-mug", "Термокружка Zilan", "Чёрная, с силиконовым держателем.", 140, ShoppingBag),
    makeProduct("vicko-thermos", "Термос классический Vicko", "Нержавеющая сталь.", 140, ShoppingBag),
    makeProduct("jhl-kettle", "Чайник наплитный JHL", "Нержавеющая сталь.", 145, ShoppingBag),
    makeProduct("floria-kettle", "Электрочайник Floria ZLN6142", "Металлический, 1,8 л, 1650 Вт.", 150, ShoppingBag),
    makeProduct("fissman-mug", "Термокружка Fissman", "Нержавеющая сталь, чёрная, 420 мл.", 150, ShoppingBag),
    makeProduct("vicko-eco", "Термокружка Vicko Eco Cup", "Лавандово-серая с белой крышкой.", 160, ShoppingBag),
    makeProduct("floria-french", "Френч-пресс Floria", "Стекло и нержавеющая сталь.", 165, ShoppingBag),
    makeProduct("heinner-thermos", "Термос Heinner Art of Dining", "Вакуумный, бордовый металлик.", 170, ShoppingBag),
    makeProduct("vinzer-teapot", "Заварочный чайник Vinzer", "Стеклянный с металлическим ситечком.", 220, ShoppingBag),
    makeProduct("handmade-teapot", "Заварочный чайник рельефный", "Ручная работа, стекло и ситечко.", 230, ShoppingBag),
    makeProduct("flamberg-kettle", "Чайник наплитный Flamberg", "Нержавеющая сталь.", 230, ShoppingBag),
    makeProduct("fissman-geyser", "Гейзерная кофеварка Fissman", "Нержавеющая сталь, 450 мл / 9 порций.", 300, ShoppingBag),
    makeProduct("zilan-led", "Электрочайник Zilan ZLN1796", "Стекло, LED-подсветка, 1,7 л, 2200 Вт.", 350, ShoppingBag),
    inquiryProduct("coffee-machines", "Кофемашины", "Место для моделей, фото и цен из админ-панели.", ShoppingBag),
  ]},
  { id: "tea-coffee", title: "Чай, кофе и напитки", subtitle: "Зерновой, молотый, растворимый кофе и чай • От 20 руб.", icon: ShoppingBag, tone: "category-mint", products: [
    makeProduct("nuri-berries", "Чай Принцесса Нури «Лесные ягоды», 25 пакетиков", "Чёрный чай.", 20, ShoppingBag), makeProduct("nuri-highland", "Чай Принцесса Нури «Высокогорный», 90 г", "Чёрный листовой.", 20, ShoppingBag), makeProduct("old-mill", "Напиток «Старая Мельница», ячмень", "Растворимый злаковый напиток.", 20, ShoppingBag), makeProduct("brumi", "Какао Brumi", "Растворимый, с витаминами и кальцием.", 22, ShoppingBag), makeProduct("cocoa-135", "Какао-напиток растворимый, 135 г", "Для горячих напитков.", 25, ShoppingBag), makeProduct("punello", "Сахар Punello, 900 г", "Белый сахар.", 25.5, ShoppingBag), makeProduct("akbar", "Чай Akbar Mixed Fruit, 20 пакетиков", "Чёрный чай, фруктовое ассорти.", 26, ShoppingBag), makeProduct("monah", "Сироп «Монах»", "Для кофе и коктейлей.", 30, ShoppingBag), makeProduct("tess-sunrise", "Чай Tess Sunrise, 100 г", "Чёрный листовой.", 30, ShoppingBag), makeProduct("greenfield-dragon", "Чай Greenfield Flying Dragon, 100 г", "Зелёный листовой.", 38, ShoppingBag), makeProduct("greenfield-spring", "Чай Greenfield Spring Melody", "С чабрецом и мятой.", 42, ShoppingBag), makeProduct("monomax-charming", "Чай Monomax Charming Moment, 80 г", "Чёрный листовой.", 45, ShoppingBag), makeProduct("monomax-earl", "Чай Monomax Earl Grey, 90 г", "Чёрный листовой.", 45, ShoppingBag), makeProduct("lipton", "Чай Lipton Yellow Label, 100 г", "Чёрный гранулированный.", 45, ShoppingBag), makeProduct("lovare", "Чай Lovare Mint Collection, 32 пакетика", "Травяной ассортимент.", 55, ShoppingBag), makeProduct("jockey-soft", "Кофе растворимый Жокей", "Мягкая упаковка.", 60, ShoppingBag), makeProduct("jockey-ground", "Кофе Жокей Крепкий, 450 г", "Молотый, тёмная обжарка.", 90, ShoppingBag), makeProduct("curtis", "Чай Curtis Elegant Earl Grey, 100 пакетиков", "Бергамот.", 105, ShoppingBag), makeProduct("tess-pleasure", "Чай Tess Pleasure, 100 пакетиков", "Шиповник и яблоко.", 105, ShoppingBag), makeProduct("piazza", "Кофе Piazza del Caffe Espresso Forte, 1 кг", "Зерновой, тёмная обжарка.", 120, ShoppingBag), makeProduct("gina-pads", "Кофе Gina Origine Kaffee Pads", "Кофе в чалдах.", 130, ShoppingBag), makeProduct("lavazza", "Кофе Lavazza Qualita Rossa", "Молотый кофе.", 150, ShoppingBag), makeProduct("hearts", "Hearts Cappuccino White, 1 кг", "Растворимый кофейный напиток.", 150, ShoppingBag), makeProduct("jacobs-gold", "Кофе Jacobs Gold", "Растворимый, стеклянная банка.", 155, ShoppingBag), makeProduct("jardin", "Кофе Jardin Gold Арабика, 240 г", "Растворимый сублимированный.", 185, ShoppingBag), makeProduct("jacobs-monarch", "Кофе Jacobs Monarch", "Растворимый, мягкая упаковка.", 190, ShoppingBag), makeProduct("barista", "Кофе Barista Pro Cappuccino, 1 кг", "Зерновой, для кофемашин.", 350, ShoppingBag), inquiryProduct("maccoffee", "MacCoffee Original 3 в 1", "Цена и фото редактируются в админ-панели.", ShoppingBag),
  ]},
  { id: "snacks", title: "Сладости и снеки к чаю и кофе", subtitle: "Шоколад, конфеты, печенье, вафли • От 4 руб.", icon: ShoppingBag, tone: "category-peach", products: [
    makeProduct("nefis", "Печенье-сэндвич Nefis Calipso", "Штучно.", 4, ShoppingBag), makeProduct("orion-pie", "Пирожное Orion Choco-Pie", "Штучно; упаковка 18 шт. — 85 руб.", 5, ShoppingBag), makeProduct("bonfetti", "Конфета вафельная Bonfetti", "Штучно.", 5, ShoppingBag), makeProduct("rono", "Батончик Rono", "Карамель и арахис.", 6, ShoppingBag), makeProduct("step-mix", "Батончик «Степ Микс»", "Сладкий перекус.", 8, ShoppingBag), makeProduct("flint", "Сухарики Flint", "Пачка.", 8.5, ShoppingBag), makeProduct("super-step", "Батончик «Супер Степ»", "Арахис и карамель.", 10, ShoppingBag), makeProduct("korovka", "Печенье «Коровка»", "Сахарное, топлёное молоко.", 10, ShoppingBag), makeProduct("yashkino", "Крекер «Яшкино»", "Хрустящий.", 10, ShoppingBag), makeProduct("raxi", "Крекер Raxi", "Солёный.", 11, ShoppingBag), makeProduct("yaw", "Сухарики Yaw! Baguette", "Палочки.", 11.5, ShoppingBag), makeProduct("maria", "Печенье Maria Premium, 200 г", "Затяжное.", 12, ShoppingBag), makeProduct("hroom", "Кукурузные чипсы Hroom", "Хрустящие.", 12, ShoppingBag), makeProduct("sushka", "Мини-сушка «Простая»", "К чаю.", 13, ShoppingBag), makeProduct("choco-boy", "Печенье Orion Choco Boy", "Шоколадное.", 13.5, ShoppingBag), makeProduct("waffles", "Вафли «Моё Обожание»", "Топлёное молоко.", 15, ShoppingBag), makeProduct("croutons", "Гренки волнистые", "Большая пачка.", 17.5, ShoppingBag), makeProduct("pobeda", "Шоколад «Победа» Classic", "Пористый, сливочный.", 20, ShoppingBag), makeProduct("roll", "Бисквитный рулет", "Клубника со сливками.", 20, ShoppingBag), makeProduct("roshen", "Печенье Roshen Multi Cake, 180 г", "Печенье-сэндвич.", 22, ShoppingBag), makeProduct("kolomenskie", "Мини-вафли «Коломенские»", "Сливочные.", 23, ShoppingBag), makeProduct("marsian", "Конфеты «Марсианка»", "Три шоколада.", 36, ShoppingBag), makeProduct("adel", "Конфеты «Адель»", "С цельным миндалём.", 58, ShoppingBag), makeProduct("sweet-secret", "Конфеты Sweet Secret", "Ассорти.", 75, ShoppingBag), makeProduct("bucuria", "Конфеты Bucuria «Moldova»", "Подарочная коробка.", 95, ShoppingBag),
  ]},
];

const products = categories.flatMap((category) => category.products);

const waterPoints: WaterPoint[] = [
  { id: 0, address: "ул. Кирова, 105", landmark: "Главный цех и розлив · напротив поликлиники", top: "47%", left: "52%", hours: "Пн–Пт 9:00–18:00", latitude: 47.7626250, longitude: 29.0023060 },
  { id: 1, address: "ул. Вальченко, 39/1", landmark: "возле круглосуточного магазина", top: "23%", left: "38%", hours: "24/7", latitude: 47.7595307, longitude: 28.9872821 },
  { id: 2, address: "ул. Вальченко, 27А", landmark: "возле бани", top: "38%", left: "57%", hours: "24/7", latitude: 47.758397, longitude: 28.988452 },
  { id: 3, address: "ул. Вальченко, 13", landmark: "рынок, бутик «Цветы»", top: "58%", left: "29%", hours: "24/7", latitude: 47.7558498, longitude: 28.9906082 },
  { id: 4, address: "ул. Вальченко, 45Б", landmark: "ТЦ «Кедр», кафе «Уау»", top: "18%", left: "73%", hours: "24/7", latitude: 47.761487, longitude: 28.987574 },
  { id: 5, address: "ул. Мичурина, 27А", landmark: "33-й магазин, круглосуточный", top: "72%", left: "59%", hours: "24/7", latitude: 47.7617692, longitude: 29.0087383 },
  { id: 6, address: "ул. Победы, 23", landmark: "магазин «Благода»", top: "77%", left: "20%", hours: "24/7", latitude: 47.7706475, longitude: 29.0003235 },
  { id: 7, address: "ул. Юбилейная, 69", landmark: "продуктовый магазин", top: "45%", left: "43%", hours: "24/7", latitude: 47.7784276, longitude: 28.9996075 },
  { id: 8, address: "ул. Юбилейная, 53", landmark: "за Сбербанком, бывший «Свежачок»", top: "32%", left: "20%", hours: "24/7", latitude: 47.7772842, longitude: 29.0009746 },
  { id: 9, address: "ул. Вершигоры, 107", landmark: "ТЦ «Ника»", top: "52%", left: "74%", hours: "24/7", latitude: 47.757671, longitude: 29.037305 },
  { id: 10, address: "ул. Вершигоры, 121А", landmark: "круглосуточный магазин", top: "83%", left: "78%", hours: "24/7", latitude: 47.758679, longitude: 29.041357 },
  { id: 11, address: "ул. Маяковского, 5", landmark: "магазин «Бегемот»", top: "12%", left: "48%", hours: "24/7", latitude: 47.7669666, longitude: 28.9982955 },
  { id: 12, address: "ул. Индустриальная, 10", landmark: "автомойка", top: "64%", left: "46%", hours: "24/7", latitude: 47.7733817, longitude: 29.0224765 },
  { id: 13, address: "ул. Гвардейская, 68", landmark: "возле военкомата", top: "67%", left: "84%", hours: "24/7", latitude: 47.7617408, longitude: 29.0202587 },
];

const photoKeyForPoint = (point: WaterPoint) => waterPointPhotoKey(point.id, waterPoints.includes(point));

const getNextFixedCycleDate = (months: number) => {
  const anchor = new Date(2026, 10, 30);
  const target = new Date(anchor.getFullYear(), anchor.getMonth() + months, 30);
  const now = new Date();
  while (target.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
    target.setMonth(target.getMonth() + months);
  }
  return target.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const shiftMonths = (months: number) => getNextFixedCycleDate(months);

const shiftDays = (_days: number) => {
  return new Date(2026, 10, 24).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const buildMaintenanceRows = (points: WaterPoint[]): MaintenanceRow[] => points.map((point, index) => ({
  pointId: point.id,
  point: point.id === 0 ? "Главный цех и розлив" : point.address.replace("ул. ", ""),
  type: "Комплексный санитарный контроль",
  lastDate: shiftDays(4 + (index % 9)),
  cartridgesDate: shiftMonths(2),
  membraneDate: shiftMonths(3),
  sanitationDate: shiftMonths(1),
  status: "Актуально",
}));

const qualityStages = [
  ["01", Filter, "Механическая грубая очистка", "Задерживает песок, ил, ржавчину и крупные нерастворимые примеси."],
  ["02", Filter, "Угольный фильтр", "Эффективно удаляет хлор, органические соединения и посторонние запахи."],
  ["03", Waves, "Ионообменное умягчение", "Баллон со смолой и солевым баком снижает жёсткость и защищает от накипи."],
  ["04", FlaskConical, "Тонкая механическая очистка", "Фильтр 5 микрон №1 удерживает мельчайшие взвеси после умягчения."],
  ["05", FlaskConical, "Дополнительная фильтрация", "Фильтр 5 микрон №2 обеспечивает двойную защиту от микрочастиц."],
  ["06", Filter, "Глубокая угольная очистка", "Угольный фильтр №1 устраняет остаточный хлор и органику."],
  ["07", Filter, "Финишная угольная фильтрация", "Угольный фильтр №2 подготавливает воду перед тонкой фильтрацией."],
  ["08", ShieldCheck, "Ультратонкая механическая защита", "Фильтр 1 микрон №1 задерживает частицы перед подачей на мембрану."],
  ["09", ShieldCheck, "Финишный барьер перед мембраной", "Фильтр 1 микрон №2 гарантирует чистоту потока для бережной работы осмоса."],
  ["10", FlaskConical, "Мембрана обратного осмоса", "Очищает воду на молекулярном уровне, удаляя до 99,8% вредных примесей, металлов, бактерий и вирусов."],
  ["11", Sparkles, "Минерализация и обогащение", "Насыщает воду сбалансированным комплексом кальция, магния и калия."],
  ["12", PackageCheck, "Накопительный бак и озонирование", "В герметичной ёмкости ночью автоматически включается озонатор для обеззараживания при хранении."],
  ["13", ShieldCheck, "Ультрафиолетовое обеззараживание", "При подаче из бака вода проходит дополнительную бактерицидную обработку УФ-лампой."],
  ["14", Sparkles, "Угольные постфильтры", "Финальная полировка перед розливом делает воду мягкой, свежей и кристально вкусной."],
] as const;

const formatPrice = (price: number) => price === 0 ? "Цена в админке" : `${price.toLocaleString("ru-RU")} ₽`;
const MAX_UPLOAD_BYTES = 1_500_000;
const MAX_REQUEST_PHOTO_BYTES = 3_200_000;
const dataUrlBytes = (value: string) => {
  const base64 = value.split(",", 2)[1] ?? "";
  return Math.ceil((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
};
const defaultPromoText = "Акция: вода 19 л по 30 руб. от 3 бутылей!";
const defaultPromoDetails = "30 руб./шт. — вода 19 л с доставкой при заказе от 3 бутылей на один адрес.\n35 руб./шт. — вода 19 л с доставкой с обменом тары при заказе 1–2 бутылей.\nГрафик: Пн–Пт 9:00–18:00, Сб 10:00–16:00, Вс — выходной.";
const defaultDeliverySchedule = "Пн–Пт 9:00–18:00, Сб 10:00–16:00, Вс — выходной";
const defaultSocialLinks = {
  telegram: "https://t.me/istochnic_ribnitsa",
  viber: "viber://chat?number=%2B37377707094",
  whatsapp: "https://wa.me/37377707094",
  instagram: "#instagram",
  facebook: "#facebook",
};

export default function Home() {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [containerChoice, setContainerChoice] = useState<ContainerChoice>("");
  const [orderComment, setOrderComment] = useState("");
  const [additionalPoints, setAdditionalPoints] = useState<WaterPoint[]>(() => {
    try { return JSON.parse(localStorage.getItem("istochnik-additional-points") ?? "[]"); } catch { return []; }
  });
  const [extraProducts, setExtraProducts] = useState<Record<string, Product[]>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("istochnik-extra-products") ?? "{}");
      return Object.fromEntries(Object.entries(saved).map(([categoryId, items]) => [categoryId, (items as Product[]).map((item) => ({ ...item, icon: ShoppingBag }))]));
    } catch { return {}; }
  });
  const [selectedPoint, setSelectedPoint] = useState(waterPoints[0]);
  const [pointPhotos, setPointPhotos] = useState<WaterPointPhotos>({});
  const [pointPhotosReady, setPointPhotosReady] = useState(false);
  const [pointPhotosUnavailable, setPointPhotosUnavailable] = useState(false);
  const [pointViewer, setPointViewer] = useState<{ photos: string[]; title: string } | null>(null);
  const pointPhotoRevision = useRef(0);
  const photosForSelectedPoint = pointPhotos[photoKeyForPoint(selectedPoint)] ?? NO_POINT_PHOTOS;
  const onPointPhotosSaved = (key: WaterPointPhotoKey, photos: string[]) => {
    pointPhotoRevision.current++;
    setPointPhotos(current => ({ ...current, [key]: photos }));
  };
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalPointId, setJournalPointId] = useState(waterPoints[0].id);
  const [categoryOpen, setCategoryOpen] = useState<Category | null>(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [inquiryType, setInquiryType] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState<"business" | "government" | null>(null);
  const [documentGallery, setDocumentGallery] = useState<"certificates" | "protocols" | null>(null);
  const [documentPhotos, setDocumentPhotos] = useState<Record<"certificates" | "protocols", string[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem("istochnik-document-photos") ?? "{\"certificates\":[],\"protocols\":[]}");
    } catch {
      return { certificates: [], protocols: [] };
    }
  });
  const [adminPhotoName, setAdminPhotoName] = useState("");
  const [adminSaved, setAdminSaved] = useState(false);
  const [googleVerification, setGoogleVerification] = useState("");
  const [metaPixelId, setMetaPixelId] = useState("");
  const [courierCopyFeedback, setCourierCopyFeedback] = useState<{ orderId: number; message: string } | null>(null);
  const [adminEmail, setAdminEmail] = useState("tati.soitu@gmail.com");
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);
  const [adminLogin, setAdminLogin] = useState("arhangeli1990");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminTab, setAdminTab] = useState<"home" | "orders" | "reviews" | "partners" | "gallery" | "water-points">("home");
  const [incomingOrders, setIncomingOrders] = useState<IncomingOrder[]>([]);
  const [incomingOrdersError, setIncomingOrdersError] = useState("");
  const [ordersReady, setOrdersReady] = useState(false);
  const ordersLoading = useRef(false);
  const [adminReviews, setAdminReviews] = useState<SiteReview[]>([]);
  const [reviewFilter, setReviewFilter] = useState<"all" | ReviewModerationStatus>("all");
  const [reviewBusyIds, setReviewBusyIds] = useState<number[]>([]);
  const [reviewAdminError, setReviewAdminError] = useState("");
  const [pendingStatusOrderIds, setPendingStatusOrderIds] = useState<number[]>([]);
  const [adminMode, setAdminMode] = useState<"home" | "point" | "product">("home");
  const [newPointAddress, setNewPointAddress] = useState("");
  const [newPointLandmark, setNewPointLandmark] = useState("");
  const [newProductTitle, setNewProductTitle] = useState("");
  const [newProductPrice, setNewProductPrice] = useState("");
  const [newProductDescription, setNewProductDescription] = useState("");
  const [newProductPhotos, setNewProductPhotos] = useState<string[]>([]);
  const [productBusy, setProductBusy] = useState(false);
  const [productError, setProductError] = useState("");
  const [newProductInStock, setNewProductInStock] = useState(true);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [newProductCategory, setNewProductCategory] = useState(categories[0].id);
  const [donationOpen, setDonationOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [orderDone, setOrderDone] = useState(false);
  const [orderSending, setOrderSending] = useState(false);
  const lastOrderAttempt = useRef<{ payload: string; key: string } | null>(null);
  const sendingOrder = useRef(false);
  const [inquiryState, setInquiryState] = useState<"idle" | "sending" | "saved">("idle");
  const [inquiryError, setInquiryError] = useState("");
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile>(() => { try { return JSON.parse(localStorage.getItem("istochnik-customer-profile") ?? "{}") as CustomerProfile; } catch { return { name: "", phone: "", address: "" }; } });
  const [orderHistory, setOrderHistory] = useState<ActiveOrder[]>(() => { try { return JSON.parse(localStorage.getItem("istochnik-order-history") ?? "[]") as ActiveOrder[]; } catch { return []; } });
  const [activeOrder, setActiveOrder] = useState<ActiveOrder | null>(() => { try { return JSON.parse(localStorage.getItem("istochnik-active-order") ?? "null") as ActiveOrder | null; } catch { return null; } });
  const previousCustomerStatus = useRef<string | null>(null);
  const [reviewText, setReviewText] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewSent, setReviewSent] = useState(() => activeOrder ? localStorage.getItem(`istochnik-review-${activeOrder.id}`) === "1" : false);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [reviewSending, setReviewSending] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [publicReviews, setPublicReviews] = useState<SiteReview[]>([]);
  const [orderSendError, setOrderSendError] = useState("");
  const [adminLoginError, setAdminLoginError] = useState("");
  const [pendingOrderCount, setPendingOrderCount] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(() => readAdminAlertPreference("istochnik-admin-alert-sound"));
  const [soundReady, setSoundReady] = useState(false);
  const [soundMessage, setSoundMessage] = useState("");
  const [desktopNotifications, setDesktopNotifications] = useState(() => readAdminAlertPreference("istochnik-admin-alert-desktop", typeof Notification !== "undefined" && Notification.permission === "granted"));
  const [desktopMessage, setDesktopMessage] = useState("");
  const [newOrderAlerts, setNewOrderAlerts] = useState<Array<{ id: number; total: number }>>([]);
  const [targetAdminOrderId, setTargetAdminOrderId] = useState<number | null>(() => window.location.pathname.replace(/\/$/, "") === "/admin" ? parseAdminOrderId(new URLSearchParams(window.location.search).get("order")) : null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null);
  const adminOrderTracker = useRef(createAdminOrderTracker());
  const adminSession = useRef({ active: false, generation: 0 });
  const adminDesktopAlerts = useRef(new Set<Notification>());
  const orderNotificationSettings = useRef({ soundEnabled, desktopNotifications });
  orderNotificationSettings.current = { soundEnabled, desktopNotifications };
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [siteVisitStats, setSiteVisitStats] = useState<SiteVisitStats>({ todayViews: 0, todayUnique: 0, totalViews: 0 });
  const notificationAudio = useRef<AudioContext | null>(null);
  const adminRememberKey = "istochnik-admin-remembered";

  const allWaterPoints = useMemo(() => [...waterPoints, ...additionalPoints], [additionalPoints]);
  const catalogCategories = useMemo(() => categories.map((category) => { const overrides = extraProducts[category.id] ?? []; const overridden = category.products.map((item) => overrides.find((saved) => saved.id === item.id) ?? item); const additions = overrides.filter((saved) => !category.products.some((item) => item.id === saved.id)); return { ...category, products: [...overridden, ...additions] }; }), [extraProducts]);
  const maintenanceRows = useMemo(() => buildMaintenanceRows(allWaterPoints), [allWaterPoints]);
  const journalPoint = allWaterPoints.find((point) => point.id === journalPointId) ?? allWaterPoints[0];
  const journalRecord = maintenanceRows.find((row) => row.pointId === journalPoint?.id) ?? maintenanceRows[0];

  useEffect(() => {
    try { localStorage.setItem("istochnik-document-photos", JSON.stringify(documentPhotos)); } catch { /* Optional local cache. */ }
  }, [documentPhotos]);
  useEffect(() => { initializeMetaPixel(metaPixelId); }, [metaPixelId]);
  useEffect(() => { try { localStorage.setItem("istochnik-customer-profile", JSON.stringify(customerProfile)); } catch { /* Optional local cache. */ } }, [customerProfile]);
  useEffect(() => { try { localStorage.setItem("istochnik-order-history", JSON.stringify(orderHistory.slice(0, 10))); } catch { /* Optional local cache. */ } }, [orderHistory]);
  useEffect(() => { try { if (activeOrder) localStorage.setItem("istochnik-active-order", JSON.stringify(activeOrder)); } catch { /* Optional local cache. */ } }, [activeOrder]);
  useEffect(() => { if (activeOrder) setOrderDone(true); }, [activeOrder?.id]);
  useEffect(() => {
    if (!activeOrder?.trackingToken) return;
    const trackingToken = activeOrder.trackingToken;
    if (previousCustomerStatus.current === null) previousCustomerStatus.current = activeOrder.status;
    const applyOrder = (next: ActiveOrder) => {
      const previousStatus = previousCustomerStatus.current;
      if (previousStatus && previousStatus !== next.status) {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const body = next.status === "Принят"
            ? "Ваш заказ принят, ожидайте звонка курьера."
            : next.status === "Отправлен"
              ? "Ваш заказ отправлен, ожидайте курьера."
              : "Ваш заказ выполнен! Оставьте, пожалуйста, оценку (1–5 звёзд) и отзыв";
          new Notification("Источник жизни — статус заказа", { body, tag: `istochnik-order-${next.id}-${next.status}` });
        }
        if (next.status === "Выполнен" && localStorage.getItem(`istochnik-review-${next.id}`) !== "1") setReviewDialogOpen(true);
      }
      previousCustomerStatus.current = next.status;
      setActiveOrder((current) => current ? { ...current, ...next, trackingToken } : current);
    };
    const refresh = async () => {
      try {
        const response = await fetch(`/api/orders/track/${encodeURIComponent(trackingToken)}`);
        if (response.ok) applyOrder({ ...await response.json() as ActiveOrder, trackingToken });
      } catch { /* SSE reconnect and this bounded polling are the recovery path. */ }
    };
    void refresh();
    const events = new EventSource(`/api/orders/track/${encodeURIComponent(trackingToken)}/events`);
    events.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as { type?: string; order?: ActiveOrder };
        if (message.type === "snapshot" && message.order) applyOrder({ ...message.order, trackingToken });
        else if (message.type === "status") void refresh();
      } catch { void refresh(); }
    };
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { window.clearInterval(timer); events.close(); };
  }, [activeOrder?.trackingToken]);
  useEffect(() => {
    try { localStorage.setItem("istochnik-additional-points", JSON.stringify(additionalPoints)); } catch { /* Optional local cache. */ }
  }, [additionalPoints]);
  useEffect(() => {
    try { localStorage.setItem("istochnik-extra-products", JSON.stringify(extraProducts)); } catch { /* Optional local cache. */ }
  }, [extraProducts]);
  useEffect(() => {
    void fetch("/api/reviews").then((response) => response.ok ? response.json() : []).then((data) => {
      if (Array.isArray(data)) setPublicReviews(data as SiteReview[]);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const syncSiteData = () => {
      const revision = pointPhotoRevision.current;
      return fetch("/api/site-data").then((response) => response.json()).then((data) => {
        if (revision === pointPhotoRevision.current) {
          if (data.settings && typeof data.settings === "object" && !Array.isArray(data.settings)) {
            setPointPhotos(readWaterPointPhotos(data.settings));
            setPointPhotosReady(true);
            setPointPhotosUnavailable(false);
          } else setPointPhotosUnavailable(true);
        }
        if (Array.isArray(data.points) && data.points.length) setAdditionalPoints((current) => [...current, ...data.points.filter((point: WaterPoint) => !current.some((existing) => existing.id === point.id)).map((point: WaterPoint) => ({ ...point, latitude: Number(point.latitude), longitude: Number(point.longitude) }))]);
        if (Array.isArray(data.catalog)) setExtraProducts(() => {
          const next: Record<string, Product[]> = {};
          for (const item of data.catalog) {
            const product: Product = { id: item.id, title: item.title, description: item.description ?? "", price: Number(item.price ?? 0), priceText: item.priceText ?? undefined, unit: item.unit ?? "за штуку", photoUrl: item.photoUrl ?? undefined, photoUrls: Array.isArray(item.photoUrls) ? item.photoUrls : (typeof item.photoUrls === "string" ? (() => { try { return JSON.parse(item.photoUrls); } catch { return []; } })() : []), inStock: item.inStock !== 0, icon: ShoppingBag, tone: item.tone ?? "product-blue" };
            next[item.categoryId] = [...(next[item.categoryId] ?? []).filter((existing) => existing.id !== product.id), product];
          }
          return next;
        });
        if (data.settings?.email) setAdminEmail(data.settings.email);
        if (data.settings?.googleVerification) setGoogleVerification(data.settings.googleVerification);
        if (typeof data.settings?.metaPixelId === "string") setMetaPixelId(data.settings.metaPixelId);
        if (data.settings?.documentPhotos) {
          try {
            const savedDocuments = JSON.parse(data.settings.documentPhotos);
            if (Array.isArray(savedDocuments?.certificates) && Array.isArray(savedDocuments?.protocols)) setDocumentPhotos(savedDocuments);
          } catch {
            // Keep the local fallback if an older setting contains invalid JSON.
          }
        }
      }).catch(() => { if (revision === pointPhotoRevision.current) setPointPhotosUnavailable(true); });
    };
    void syncSiteData();
    const timer = window.setInterval(() => void syncSiteData(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (window.location.pathname.replace(/\/$/, "") === "/admin") void openAdminPanel();
  }, []);

  useEffect(() => {
    try { if (localStorage.getItem(adminRememberKey) !== "1") return; } catch { return; }
    void fetch("/api/admin/session").then((response) => response.json()).then((data) => {
      if (!data.authenticated) {
        localStorage.removeItem(adminRememberKey);
        return;
      }
      beginAdminSession();
      void loadIncomingOrders();
      void loadAdminReviews();
      void loadSiteVisitStats();
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!adminAuthenticated) return;
    // Poll TiDB through stateless requests; Vercel instances do not share event emitters.
    const refresh = () => {
      if (typeof Notification !== "undefined" && orderNotificationSettings.current.desktopNotifications && Notification.permission !== "granted") setDesktopMessage(Notification.permission === "denied" ? "Уведомления заблокированы. Разрешите их в настройках браузера." : "Разрешите уведомления кнопкой ниже.");
      if (notificationAudio.current?.state !== "running") setSoundReady(false);
      void loadIncomingOrders();
    };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    refresh();
    const orderRefresh = window.setInterval(refresh, 5000);
    const statsRefresh = window.setInterval(() => { void loadSiteVisitStats(); void loadAdminReviews(); }, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", onVisibility); window.clearInterval(orderRefresh); window.clearInterval(statsRefresh); };
  }, [adminAuthenticated]);

  useEffect(() => {
    if (!adminAuthenticated || !adminOpen || targetAdminOrderId === null) return;
    setAdminTab("orders");
    setAdminMode("home");
  }, [adminAuthenticated, adminOpen, targetAdminOrderId]);

  useEffect(() => {
    if (!adminAuthenticated || !adminOpen || targetAdminOrderId === null) return;
    if (adminTab !== "orders" || !incomingOrders.some(order => order.id === targetAdminOrderId)) return;
    const frame = window.requestAnimationFrame(() => {
      const element = document.getElementById(`admin-order-${targetAdminOrderId}`);
      if (!element) return;
      element.scrollIntoView({ behavior: "auto", block: "center" });
      element.focus({ preventScroll: true });
      setHighlightedOrderId(targetAdminOrderId);
      setNewOrderAlerts(alerts => alerts.filter(order => order.id !== targetAdminOrderId));
      setTargetAdminOrderId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [adminAuthenticated, adminOpen, adminTab, incomingOrders, targetAdminOrderId]);

  useEffect(() => {
    if (highlightedOrderId === null) return;
    const timer = window.setTimeout(() => setHighlightedOrderId(null), 5000);
    return () => window.clearTimeout(timer);
  }, [highlightedOrderId]);

  useEffect(() => () => {
    adminSession.current.active = false;
    adminSession.current.generation++;
    adminDesktopAlerts.current.forEach(notification => notification.close());
    if (notificationAudio.current) void notificationAudio.current.close().catch(() => undefined);
  }, []);

  useEffect(() => {
    setInquiryState("idle");
    setInquiryError("");
  }, [inquiryType, partnerOpen]);

  useEffect(() => {
    const captureInstallPrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    return () => window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
  }, []);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const containers = containerSummary(cart, containerChoice);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const cartTotal = cartSubtotal + containers.surcharge;

  useEffect(() => {
    if (!containers.required) setContainerChoice("");
  }, [containers.required]);

  const repeatLastOrder = () => {
    const last = orderHistory[0];
    if (!last) return;
    const repeated = repeatCart(last.items ?? [], catalogCategories.flatMap((category) => category.products));
    if (!repeated.length) {
      setOrderSendError("Товары прошлого заказа сейчас недоступны. Выберите товары в каталоге.");
      return;
    }
    setCart(repeated);
    setContainerChoice("");
    setOrderSendError("");
  };

  const selectedPointIndex = useMemo(
    () => allWaterPoints.findIndex((point) => point.id === selectedPoint.id),
    [selectedPoint.id],
  );

  const scrollTo = (id: string) => {
    setMobileNavOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addToCart = (product: Product) => {
    setOrderDone(false);
    setCart((current) => addCartProduct(current, product));
    setCartOpen(true);
  };

  const openProduct = (product: Product) => {
    if (product.price === 0) {
      setInquiryType(product.id === "professional-request" ? "professional" : product.id === "cooler-request" ? "cooler" : "product");
      return;
    }
    addToCart(product);
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((current) => changeCartQuantity(current, id, delta));
  };

  const submitOrder = async (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    if (lastOrderAttempt.current?.payload !== serialized) lastOrderAttempt.current = { payload: serialized, key: crypto.randomUUID() };
    let response: Response;
    try {
      response = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, requestKey: lastOrderAttempt.current.key }) });
    } catch {
      throw new Error("Сайт не получил подтверждение. Проверьте соединение и повторите отправку.");
    }
    const result = await response.json().catch(() => ({})) as { accepted?: boolean; orderId?: number; trackingToken?: string; status?: IncomingOrder["status"]; error?: string };
    if (!response.ok || !result.accepted || !Number.isSafeInteger(result.orderId) || !result.trackingToken) {
      throw new Error(result.error ?? "Сайт не получил подтверждение. Повторите отправку.");
    }
    lastOrderAttempt.current = null;
    return { id: result.orderId!, trackingToken: result.trackingToken, status: result.status ?? "Новый" };
  };

  const handleOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendingOrder.current || !cart.length) return;
    if (containers.required && !containerChoice) {
      setOrderSendError("Выберите, есть ли пустая бутыль 19 л на обмен.");
      return;
    }
    sendingOrder.current = true;
    setOrderSending(true);
    setOrderSendError("");
    const form = new FormData(event.currentTarget);
    const prepared = prepareWaterOrder(cart.map(({ id, title, quantity, price }) => ({ id, title, quantity, price })), containerChoice, orderComment);
    const payload = {
      customer: { name: form.get("name"), phone: form.get("phone"), district: form.get("district"), address: form.get("address"), comment: prepared.comment },
      payment: form.get("payment"),
      items: prepared.items,
      total: prepared.total,
    };
    try {
      const result = await submitOrder(payload);
      const saved: ActiveOrder = {
        ...result, type: "order",
        customerName: String(payload.customer.name ?? ""), phone: String(payload.customer.phone ?? ""),
        address: String(payload.customer.address ?? ""), items: payload.items, total: payload.total,
        comment: payload.customer.comment,
        createdAt: new Date().toISOString(),
      };
      setActiveOrder(saved);
      setOrderHistory((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      setCustomerProfile({ name: String(payload.customer.name ?? ""), phone: String(payload.customer.phone ?? ""), address: String(payload.customer.address ?? "") });
      previousCustomerStatus.current = saved.status;
      setReviewSent(false);
      setReviewText("");
      setOrderDone(true);
      setCart([]);
      setContainerChoice("");
      setOrderComment("");
      try { trackMetaLead(metaPixelId); } catch { /* Analytics must not affect an accepted order. */ }
    } catch (error) {
      setOrderSendError(error instanceof Error ? error.message : "Не удалось отправить заказ. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      sendingOrder.current = false;
      setOrderSending(false);
    }
  };

  const handleReviewSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeOrder || activeOrder.status !== "Выполнен") return;
    setReviewSending(true);
    setReviewError("");
    try {
      const response = await fetch("/api/reviews", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: reviewRating, text: reviewText, orderId: activeOrder.id, trackingToken: activeOrder.trackingToken }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось сохранить отзыв. Попробуйте ещё раз.");
      localStorage.setItem(`istochnik-review-${activeOrder.id}`, "1");
      setReviewSent(true);
      setReviewDialogOpen(false);
      setReviewError("");
      void refreshPublicReviews();
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Не удалось сохранить отзыв. Попробуйте ещё раз.");
    } finally {
      setReviewSending(false);
    }
  };

  const sendInquiry = async (payload: Record<string, unknown>) => {
    if (sendingOrder.current || inquiryState === "saved") return;
    sendingOrder.current = true;
    setInquiryState("sending");
    setInquiryError("");
    try {
      await submitOrder(payload);
      setInquiryState("saved");
    } catch (error) {
      setInquiryError(error instanceof Error ? error.message : "Не удалось отправить заявку. Попробуйте ещё раз.");
      setInquiryState("idle");
    } finally {
      sendingOrder.current = false;
    }
  };

  const handleInquiry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await sendInquiry({ type: inquiryType, customer: { name: form.get("inquiryName"), phone: form.get("inquiryPhone"), objectType: form.get("objectType"), comment: form.get("inquiryComment") }, items: [], total: 0 });
  };

  const handlePartnerInquiry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await sendInquiry({ type: partnerOpen === "business" ? "partner-business" : "government-institution", customer: { name: form.get("partnerName"), organization: form.get("partnerOrganization"), city: form.get("partnerCity"), phone: form.get("partnerPhone"), comment: form.get("partnerComment") }, items: [], total: 0 });
  };

  const uploadDocumentPhotos = (kind: "certificates" | "protocols", files: FileList | null) => {
    if (!files?.length) return;
    const readers = Array.from(files).map((file) => new Promise<string>((resolve, reject) => {
      if (file.size > MAX_UPLOAD_BYTES) return reject(new Error("Фотография слишком большая. Сожмите её до разрешённого размера (до 1.5 МБ) перед загрузкой"));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Не удалось прочитать документ."));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file);
    }));
    void Promise.all(readers).then((urls) => {
      const next = [...documentPhotos[kind], ...urls];
      if (next.reduce((sum, photo) => sum + dataUrlBytes(photo), 0) > MAX_REQUEST_PHOTO_BYTES) throw new Error("Общий размер документов слишком большой для отправки.");
      setDocumentPhotos((current) => ({ ...current, [kind]: next }));
    }).catch((error) => setOrderSendError(error instanceof Error ? error.message : "Не удалось загрузить документ."));
  };

  const removeDocumentPhoto = (kind: "certificates" | "protocols", index: number) => {
    setDocumentPhotos((current) => ({ ...current, [kind]: current[kind].filter((_, photoIndex) => photoIndex !== index) }));
  };

  const saveGoogleVerification = () => {
    const raw = googleVerification.trim();
    if (raw) {
      const content = raw.match(/content=["']([^"']+)["']/i)?.[1] ?? raw;
      let meta = document.querySelector('meta[name="google-site-verification"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "google-site-verification");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", content);
    }
    setAdminSaved(true);
  };

  const beginAdminSession = () => {
    if (!adminSession.current.active) {
      adminSession.current = { active: true, generation: adminSession.current.generation + 1 };
      adminOrderTracker.current.reset();
      ordersLoading.current = false;
      setOrdersReady(false);
    }
    setAdminAuthenticated(true);
  };

  const endAdminSession = () => {
    adminSession.current = { active: false, generation: adminSession.current.generation + 1 };
    ordersLoading.current = false;
    adminOrderTracker.current.reset();
    adminDesktopAlerts.current.forEach(notification => notification.close());
    adminDesktopAlerts.current.clear();
    setNewOrderAlerts([]);
    setHighlightedOrderId(null);
    setPendingOrderCount(0);
    setIncomingOrders([]);
    setOrdersReady(false);
    setAdminAuthenticated(false);
    setAdminOpen(false);
    try { localStorage.removeItem(adminRememberKey); } catch { /* Cookie remains authoritative. */ }
  };

  const openAdminOrder = (id: number) => {
    setTargetAdminOrderId(id);
    setHighlightedOrderId(null);
    if (!adminSession.current.active) { void openAdminPanel(); return; }
    setAdminMode("home");
    setAdminTab("orders");
    setAdminOpen(true);
    void loadIncomingOrders();
  };

  const playNotificationSound = () => {
    const context = notificationAudio.current;
    if (!context || context.state !== "running") {
      setSoundReady(false);
      setSoundMessage("Нажмите «Включить/проверить звук» в этой вкладке, чтобы разрешить воспроизведение.");
      return;
    }
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(1320, context.currentTime + 0.14);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.22, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.35);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start();
    oscillator.stop(context.currentTime + 0.36);
  };

  // Call resume synchronously from a user gesture, never from the polling timer.
  const unlockNotificationSound = async (test = false) => {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) { setSoundMessage("Этот браузер не поддерживает звук уведомлений."); return; }
    try {
      const context = notificationAudio.current ?? new AudioContextClass();
      notificationAudio.current = context;
      await context.resume();
      if (!adminSession.current.active) return;
      setSoundReady(context.state === "running");
      setSoundMessage(context.state === "running" ? "" : "Браузер приостановил звук. Нажмите кнопку проверки ещё раз.");
      if (test) playNotificationSound();
    } catch { setSoundReady(false); setSoundMessage("Не удалось включить звук. Проверьте настройки браузера и повторите."); }
  };

  const enableNotificationSound = () => {
    setSoundEnabled(true);
    orderNotificationSettings.current.soundEnabled = true;
    saveAdminAlertPreference("istochnik-admin-alert-sound", true);
    void unlockNotificationSound(true);
  };

  const requestDesktopNotifications = async () => {
    if (typeof Notification === "undefined" || !window.isSecureContext) { setDesktopMessage("Уведомления недоступны в этом браузере. Используйте HTTPS и поддерживаемый браузер."); return; }
    try {
      const permission = await Notification.requestPermission();
      const enabled = permission === "granted";
      setDesktopNotifications(enabled);
      orderNotificationSettings.current.desktopNotifications = enabled;
      saveAdminAlertPreference("istochnik-admin-alert-desktop", enabled);
      setDesktopMessage(enabled ? "" : permission === "denied" ? "Уведомления заблокированы. Разрешите их в настройках браузера." : "Разрешение не выдано. Можно попробовать ещё раз.");
    } catch { setDesktopMessage("Браузер не разрешил уведомления. Внутреннее оповещение останется доступно."); }
  };

  const installApp = async () => {
    if (!installPrompt) {
      window.alert("В браузере откройте меню и выберите «Добавить на главный экран».");
      return;
    }
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const loadSiteVisitStats = async () => {
    try {
      const response = await fetch("/api/admin/stats");
      if (response.ok) setSiteVisitStats(await response.json() as SiteVisitStats);
    } catch { /* Keep the last successful values. */ }
  };

  const loadIncomingOrders = async () => {
    if (!adminSession.current.active || ordersLoading.current) return;
    const generation = adminSession.current.generation;
    ordersLoading.current = true;
    try {
      const response = await fetch("/api/admin/orders", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!adminSession.current.active || generation !== adminSession.current.generation) return;
      if (response.status === 401 || response.status === 403) {
        endAdminSession();
        setAdminLoginError("Сеанс закончился. Войдите в админ-панель снова.");
        setAdminLoginOpen(true);
        return;
      }
      if (!response.ok) throw new Error("Не удалось загрузить заказы. Список обновится автоматически.");
      const orders = await response.json() as IncomingOrder[];
      if (!adminSession.current.active || generation !== adminSession.current.generation) return;
      if (!Array.isArray(orders)) throw new Error("Не удалось прочитать список заказов.");
      const freshOrders = adminOrderTracker.current.collect(orders);
      setPendingOrderCount(orders.filter((order) => order.status === "Новый").length);
      setIncomingOrders(orders);
      setIncomingOrdersError("");
      setOrdersReady(true);
      if (freshOrders.length > 0) {
        setNewOrderAlerts(previous => [...freshOrders.map(({ id, total }) => ({ id, total })), ...previous]);
        const preferences = orderNotificationSettings.current;
        try { if (preferences.soundEnabled) playNotificationSound(); } catch { setSoundMessage("Не удалось воспроизвести звук. Нажмите кнопку проверки."); }
        if (preferences.desktopNotifications && typeof Notification !== "undefined" && Notification.permission === "granted") {
          for (const order of freshOrders) {
            try {
              const { title, options } = adminOrderNotification(order);
              const notification = new Notification(title, options);
              adminDesktopAlerts.current.add(notification);
              notification.onclose = () => adminDesktopAlerts.current.delete(notification);
              notification.onclick = () => {
                window.focus();
                notification.close();
                openAdminOrder(order.id);
              };
            } catch { setDesktopMessage("Системное уведомление недоступно. Новый заказ показан в панели."); }
          }
        }
      }
    } catch (error) {
      if (adminSession.current.active && generation === adminSession.current.generation) setIncomingOrdersError(error instanceof Error ? error.message : "Не удалось загрузить заказы.");
    } finally {
      if (generation === adminSession.current.generation) ordersLoading.current = false;
    }
  };

  const loadAdminReviews = async () => { try { const response = await fetch("/api/admin/reviews"); if (response.ok) setAdminReviews(await response.json() as SiteReview[]); } catch { /* Retry on next refresh. */ } };
  const refreshPublicReviews = async () => { try { const response = await fetch("/api/reviews"); if (response.ok) setPublicReviews(await response.json() as SiteReview[]); } catch { /* Retain last approved list. */ } };
  const setReviewModeration = async (id: number, status: "Опубликован" | "Скрыт") => { setReviewAdminError(""); setReviewBusyIds((ids) => [...ids, id]); try { const response = await fetch(`/api/admin/reviews/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }); const result = await response.json().catch(() => ({})) as { error?: string }; if (!response.ok) throw new Error(result.error ?? "Не удалось изменить статус отзыва."); await Promise.all([loadAdminReviews(), refreshPublicReviews()]); } catch (error) { setReviewAdminError(error instanceof Error ? error.message : "Не удалось изменить статус отзыва."); } finally { setReviewBusyIds((ids) => ids.filter((reviewId) => reviewId !== id)); } };
  const removeAdminReview = async (id: number) => { if (!window.confirm("Удалить этот отзыв без возможности восстановления?")) return; setReviewAdminError(""); setReviewBusyIds((ids) => [...ids, id]); try { const response = await fetch(`/api/admin/reviews/${id}`, { method: "DELETE" }); const result = await response.json().catch(() => ({})) as { error?: string }; if (!response.ok) throw new Error(result.error ?? "Не удалось удалить отзыв."); await Promise.all([loadAdminReviews(), refreshPublicReviews()]); } catch (error) { setReviewAdminError(error instanceof Error ? error.message : "Не удалось удалить отзыв."); } finally { setReviewBusyIds((ids) => ids.filter((reviewId) => reviewId !== id)); } };
  const openAdminPanel = async () => {
    try {
      const response = await fetch("/api/admin/session", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.authenticated) {
        try { localStorage.setItem(adminRememberKey, "1"); } catch { /* Session cookie is sufficient. */ }
        beginAdminSession();
        setAdminOpen(true);
        void loadIncomingOrders();
        void loadAdminReviews();
        void loadSiteVisitStats();
        return;
      }
      setAdminLoginError("");
    } catch {
      setAdminLoginError("Не удалось проверить сеанс. Попробуйте войти.");
    }
    setAdminLoginOpen(true);
  };

  const handleAdminLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let response: Response;
    try { response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login: adminLogin, password: adminPassword }) }); }
    catch { setAdminLoginError("Не удалось связаться с сайтом. Попробуйте снова."); return; }
    if (!response.ok) {
      const data = await response.json().catch(() => ({ error: "Не удалось войти" }));
      setAdminLoginError(data.error ?? "Неверный логин или пароль");
      return;
    }
    setAdminLoginError("");
    setAdminPassword("");
    setAdminLoginOpen(false);
    try { localStorage.setItem(adminRememberKey, "1"); } catch { /* Session cookie is sufficient. */ }
    beginAdminSession();
    setAdminOpen(true);
    await loadIncomingOrders();
    await loadSiteVisitStats();
  };

  const copyCourierOrder = async (order: IncomingOrder) => {
    const items = (order.items ?? []).map((item) => `${item.title || "Товар"} × ${item.quantity ?? 1}`).join(", ") || "—";
    const message = [
      `Заказ №${order.id}`,
      `Клиент: ${order.customerName || "—"}`,
      `Телефон: ${order.phone || "—"}`,
      `Адрес: ${order.address || order.organization || order.city || "—"}`,
      `Состав: ${items}`,
      `Сумма: ${Number(order.total || 0).toLocaleString("ru-RU")} руб.`,
      `Комментарий: ${order.comment?.trim() || "нет"}`,
    ].join("\n");
    const fallbackCopy = () => {
      const field = document.createElement("textarea");
      field.value = message;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      try {
        if (!document.execCommand("copy")) throw new Error("Clipboard copy failed");
      } finally {
        field.remove();
      }
    };
    try {
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(message); }
        catch { fallbackCopy(); }
      } else {
        fallbackCopy();
      }
      setCourierCopyFeedback({ orderId: order.id, message: "Скопировано для курьера!" });
      window.setTimeout(() => setCourierCopyFeedback((current) => current?.orderId === order.id ? null : current), 2500);
    } catch {
      setCourierCopyFeedback({ orderId: order.id, message: "Не удалось скопировать" });
      window.setTimeout(() => setCourierCopyFeedback((current) => current?.orderId === order.id ? null : current), 2500);
    }
  };
  const updateIncomingOrder = async (id: number) => {
    const currentOrder = incomingOrders.find((order) => order.id === id);
    if (!currentOrder || currentOrder.status === "Выполнен" || pendingStatusOrderIds.includes(id)) return;
    setPendingStatusOrderIds((current) => [...current, id]);
    try {
      const response = await fetch(`/api/admin/orders/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedStatus: currentOrder.status }) });
      if (!response.ok) return;
      const result = await response.json() as { status?: IncomingOrder["status"]; advanced?: boolean };
      if (result.status) {
        setIncomingOrders((current) => current.map((order) => order.id === id ? { ...order, status: result.status! } : order));
        setPendingOrderCount((current) => result.advanced && result.status !== "Новый" ? Math.max(0, current - 1) : current);
      }
    } finally {
      setPendingStatusOrderIds((current) => current.filter((orderId) => orderId !== id));
    }
  };

  const saveAdminSettings = async () => {
    const serializedDocuments = JSON.stringify(documentPhotos);
    if (serializedDocuments.length > MAX_REQUEST_PHOTO_BYTES) { setOrderSendError("Общий размер документов слишком большой для отправки."); return; }
    const response = await fetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: adminEmail, googleVerification, metaPixelId: metaPixelId.trim(), documentPhotos: serializedDocuments }) });
    if (!response.ok) { const result = await response.json().catch(() => ({})) as { error?: string }; setOrderSendError(result.error ?? "Не удалось сохранить настройки сайта."); return; }
    saveGoogleVerification();
    setAdminSaved(true);
  };

  const addWaterPoint = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newPointAddress.trim()) return;
    const id = Math.max(...allWaterPoints.map((point) => point.id), 0) + 1;
    const latitude = Number((event.currentTarget.elements.namedItem("pointLatitude") as HTMLInputElement)?.value);
    const longitude = Number((event.currentTarget.elements.namedItem("pointLongitude") as HTMLInputElement)?.value);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) { setAdminSaved(false); return; }
    const point: WaterPoint = { id, address: newPointAddress.trim(), landmark: newPointLandmark.trim() || "Новый водомат", top: `${22 + ((id * 17) % 62)}%`, left: `${18 + ((id * 29) % 68)}%`, latitude, longitude, hours: "24/7" };
    const response = await fetch("/api/admin/water-points", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(point) });
    if (!response.ok) { setOrderSendError("Не удалось сохранить водомат в базе."); return; }
    const saved = await response.json() as { id?: number };
    setAdditionalPoints((current) => [...current, { ...point, id: saved.id ?? id }]);
    setNewPointAddress("");
    setNewPointLandmark("");
    setAdminSaved(true);
    setAdminMode("home");
  };

  const selectProductPhotos = async (files: File[]) => {
    if (!files.length || productBusy) return;
    setProductBusy(true);
    setProductError("");
    try {
      const photos: string[] = [];
      for (const file of files.slice(0, 4)) photos.push(await compressPhoto(file));
      setNewProductPhotos(photos);
    } catch (error) {
      setProductError(error instanceof Error ? error.message : "Не удалось обработать фото.");
    } finally {
      setProductBusy(false);
    }
  };

  const addCatalogProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newProductTitle.trim() || productBusy) return;
    setProductBusy(true);
    setProductError("");
    const id = editingProductId ?? `admin-${Date.now()}`;
    try {
      const photos: string[] = [];
      for (const photo of newProductPhotos) photos.push(await uploadPhoto(photo));
      const product: Product = { id, title: newProductTitle.trim(), description: newProductDescription.trim(), price: Number(newProductPrice) || 0, priceText: Number(newProductPrice) ? undefined : "Уточнить цену", unit: "за штуку", photoUrl: photos[0], photoUrls: photos, inStock: newProductInStock, icon: ShoppingBag, tone: "product-blue" };
      let response: Response;
      try { response = await fetch("/api/admin/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...product, categoryId: newProductCategory, icon: undefined }) }); }
      catch { throw new Error("Сайт не подтвердил сохранение товара. Проверьте соединение и попробуйте снова."); }
      const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Не удалось сохранить товар в базе.");
      setExtraProducts((current) => ({ ...Object.fromEntries(Object.entries(current).map(([key, items]) => [key, items.filter((item) => item.id !== id)])), [newProductCategory]: [...(current[newProductCategory] ?? []).filter((item) => item.id !== id), product] }));
      setNewProductTitle(""); setNewProductDescription(""); setNewProductPrice(""); setNewProductPhotos([]); setEditingProductId(null); setNewProductInStock(true); setAdminSaved(true); setAdminMode("home");
    } catch (error) {
      setProductError(error instanceof Error ? error.message : "Не удалось сохранить товар.");
    } finally {
      setProductBusy(false);
    }
  };
  const editCatalogProduct = (product: Product, categoryId: string) => { setProductError(""); setEditingProductId(product.id); setNewProductCategory(categoryId); setNewProductTitle(product.title); setNewProductDescription(product.description); setNewProductPrice(String(product.price)); setNewProductPhotos(product.photoUrls?.length ? product.photoUrls : (product.photoUrl ? [product.photoUrl] : [])); setNewProductInStock(product.inStock !== false); setAdminMode("product"); };

  return (
    <div className="site-shell">{adminAuthenticated && <a className="admin-quick-link" href="/admin"><Settings2 size={15} /> Админ-панель</a>}{adminAuthenticated && pendingOrderCount > 0 && <button className="admin-notification-bell" onClick={() => { setAdminOpen(true); setAdminTab("orders"); void loadIncomingOrders(); }} aria-label="Открыть новые заказы"><Bell size={21} /><strong>{pendingOrderCount}</strong><span>Новые заказы</span></button>}
      <header className="site-header">
        <div className="nav-wrap">
          <button className="brand" onClick={() => scrollTo("top")} aria-label="Источник жизни — наверх">
            <img className="brand-logo-image" src={logoImage} alt="" />
            <span className="brand-copy"><strong>Источник жизни</strong><small>чистая питьевая вода</small></span>
          </button>
          <span className="header-address">Главный цех и розлив: ПМР, г. Рыбница, ул. Кирова, 105 (напротив поликлиники)</span>
          <nav className={`main-nav ${mobileNavOpen ? "is-open" : ""}`}>
            <button onClick={() => scrollTo("delivery")}>Доставка</button>
            <button onClick={() => scrollTo("about")}>О нас</button>
            <button onClick={() => scrollTo("waterpoints")}>Водоматы</button>
            <button onClick={() => scrollTo("quality")}>О качестве</button>
            <button onClick={() => scrollTo("journal")}>Обслуживание</button><button className="install-app-button" onClick={() => void installApp()}><Download size={14} /> Установить приложение</button>
          </nav>
          <div className="nav-actions">
            <div className="contact-cluster"><a className="phone-link" href="tel:+37377707094"><Phone size={15} /> +373 777 070 94</a><a className="social-link telegram" href="https://t.me/istochnic_ribnitsa" target="_blank" rel="noreferrer" aria-label="Telegram"><Send size={13} /></a><a className="social-link viber" href="viber://chat?number=%2B37377707094" target="_blank" rel="noreferrer" aria-label="Viber"><MessageCircle size={13} /></a><a className="social-link whatsapp" href="https://wa.me/37377707094" target="_blank" rel="noreferrer" aria-label="WhatsApp"><MessageCircle size={13} /></a><a className="social-link" href="https://www.instagram.com/istochnik_zhizni_rybnitsa/" target="_blank" rel="noreferrer" aria-label="Instagram"><Instagram size={13} /></a><a className="social-link" href="https://www.facebook.com/profile.php?id=61595567288384" target="_blank" rel="noreferrer" aria-label="Facebook"><Facebook size={13} /></a></div>
            <button className="cart-button" onClick={() => setCartOpen(true)} aria-label="Открыть корзину">
              <ShoppingBag size={18} />
              <span>Корзина</span>
              {cartCount > 0 && <b>{cartCount}</b>}
            </button>
            <button className="menu-button" onClick={() => setMobileNavOpen((open) => !open)} aria-label="Открыть меню"><Menu size={21} /></button>
          </div>
          <a className="mobile-phone-bar" href="tel:+37377707094"><Phone size={15} /> +373 777 070 94 <span>Позвонить</span></a>
        </div>
      </header>

      <main id="top">
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> Рыбница · работаем 24/7</div>
            <h1>Чистая вода<br /><em>рядом с вами.</em></h1>
            <p className="hero-lead">Доставим воду 19 л домой и в офис, нальём в вашу тару в цеху или подскажем ближайший водомат.</p>
            <p className="hero-address"><MapPin size={14} /> Главный цех и розлив: ПМР, г. Рыбница, ул. Кирова, 105 (напротив поликлиники)</p>
            <div className="hero-actions">
              <button className="button button-primary" onClick={() => scrollTo("delivery")}>Заказать доставку <ArrowRight size={17} /></button>
              <button className="button button-ghost" onClick={() => scrollTo("waterpoints")}>Найти водомат <MapPin size={17} /></button>
            </div>
            <button className="button button-ghost hero-install-button" onClick={() => void installApp()}><Download size={15} /> Установить приложение на телефон</button>
            <button type="button" className="hero-note" onClick={() => scrollTo("journal")} aria-label="Перейти к журналу замены фильтров и обслуживания водоматов"><ShieldCheck size={17} /><span>Показываем, когда меняли фильтры.<br /><strong>Потому что вам важно знать.</strong></span></button>
          </div>
          <div className="hero-visual" aria-label="Чистая питьевая вода">
            <div className="hero-photo" />
            <div className="hero-glow" />
            <div className="hero-badge hero-badge-top"><span className="status-dot" /> Все водоматы работают</div>
            <div className="hero-watermark"><Droplets size={30} /><span>чистая<br /><b>вода</b></span></div>
            <button className="hero-order-card" onClick={() => setPromoOpen(true)}>
              <div className="hero-card-icon"><Truck size={20} /></div>
              <div><strong>Акция: вода 19 л по 30 руб. от 3 бутылей!</strong><span>Нажмите, чтобы посмотреть все акции и условия доставки</span></div>
              <ArrowUpRight size={17} />
            </button>
          </div>
        </section>

        <section className="trust-strip">
          <div><strong>14</strong><span>ступеней очистки</span></div>
          <div><strong>24/7</strong><span>доступ к чистой воде</span></div>
          <div><strong>1 ₽/л</strong><span>розлив в цеху и водоматах</span></div>
          <button className="trust-action" onClick={() => setScheduleOpen(true)}><strong>График доставки</strong><span>Пн–Пт 9:00–18:00, Сб 10:00–16:00</span></button>
        </section>

        <section id="delivery" className="section section-products">
          <div className="section-heading heading-split">
            <div><span className="section-kicker">Вода и всё для неё</span><h2>Выбирайте то,<br /><em>что нужно сегодня.</em></h2></div>
            <p>Закажите доставку в пару кликов или выберите товары для дома, офиса и кофеен. Без лишних звонков и ожидания.</p>
          </div>
          <div className="category-hint full-width"><Clock3 size={14} /> Доставка по Рыбнице: Пн–Пт 9:00–18:00, Сб 10:00–16:00 • От 3 бутылей — 30 руб./шт.</div>
          <div className="category-window-grid">
            {catalogCategories.map((category, index) => { const Icon = category.icon; return <button className={`category-window ${category.tone} ${index === 0 ? "is-featured" : ""}`} key={category.id} onClick={() => setCategoryOpen(category)}><span className="category-window-number">0{index + 1}</span><span className="category-window-icon"><Icon size={25} /></span><strong>{category.title}</strong><small>{category.subtitle}</small><span className="category-window-link">Открыть товары <ArrowRight size={14} /></span></button>; })}
          </div>
        </section>

        <section className="commercial-section"><div className="section-heading"><span className="section-kicker">Партнёрам и организациям</span><h2>Решения для<br /><em>вашего дела.</em></h2></div><div className="commercial-grid"><button className="commercial-card professional" onClick={() => setInquiryType("professional")}><span className="commercial-icon"><FlaskConical size={22} /></span><strong>Профессиональные системы водоочистки</strong><small>Для производств, кофеен, ресторанов, домов и квартир</small><span>Получить расчёт <ArrowRight size={15} /></span></button><button className="commercial-card business" onClick={() => setPartnerOpen("business")}><span className="commercial-icon"><ShoppingBag size={22} /></span><strong>Магазинам и бизнесу — вода под реализацию и снабжение</strong><small>Для магазинов, офисов, кафе и предприятий</small><span>Открыть предложение <ArrowRight size={15} /></span></button><button className="commercial-card government" onClick={() => setPartnerOpen("government")}><span className="commercial-icon"><FileText size={22} /></span><strong>Для госучреждений — льготный тариф 30 руб. от 2 бутылей</strong><small>Официальный договор и полный пакет документов</small><span>Открыть предложение <ArrowRight size={15} /></span></button></div><PartnerStoresPublicSection /></section>

        <section id="waterpoints" className="section map-section">
          <div className="section-heading heading-split"><div><span className="section-kicker">Всегда рядом</span><h2>Найдите свой<br /><em>водомат.</em></h2></div><p>Все 13 точек работают круглосуточно. Главный цех и розлив: ПМР, г. Рыбница, ул. Кирова, 105 (напротив поликлиники). Розлив — 1 рубль ПМР за литр.</p></div>
          <div className="map-layout">
            <div className="point-list">
              <div className="point-list-head"><strong>13 водоматов + цех</strong><span>Рыбница</span></div>
              <div className="point-scroll">
                {allWaterPoints.map((point, index) => <button className={`point-row ${photoKeyForPoint(selectedPoint) === photoKeyForPoint(point) ? "selected" : ""}`} key={photoKeyForPoint(point)} onClick={() => { setSelectedPoint(point); setJournalPointId(point.id); }}><span className="point-number">{String(index + 1).padStart(2, "0")}</span><span className="point-detail"><strong>{point.address}</strong><small>{point.landmark}</small></span><ChevronRight size={16} /></button>)}
              </div>
            </div>
            <div className="map-card">
              <div className="map-toolbar"><span><span className="live-dot" /> Сейчас открыто</span><span className="map-label">Схема Рыбницы</span></div>
              <div className="map-canvas">
                <div className="map-river" /><div className="map-road road-one" /><div className="map-road road-two" /><div className="map-road road-three" /><div className="map-district district-one">ЦЕНТР</div><div className="map-district district-two">ВАЛЬЧЕНКО</div><div className="map-district district-three">ВЕРШИГОРЫ</div>
                {allWaterPoints.map((point) => <button className={`map-marker ${photoKeyForPoint(selectedPoint) === photoKeyForPoint(point) ? "active" : ""}`} style={{ top: point.top, left: point.left }} key={photoKeyForPoint(point)} onClick={() => setSelectedPoint(point)} aria-label={point.address}><Droplets size={13} /></button>)}
           <div className="map-popup"><div><span className="status-pill"><span className="status-dot" /> Работает</span><strong>{selectedPoint.address}</strong><span>{selectedPoint.landmark} · {selectedPoint.hours}</span></div><div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}><button type="button" className="button button-ghost" onClick={() => { setJournalPointId(selectedPoint.id); setJournalOpen(true); }}>Обслуживание</button>{photosForSelectedPoint.length > 0 && <button type="button" className="button button-ghost" onClick={() => setPointViewer({ photos: photosForSelectedPoint, title: selectedPoint.address })}>Фото</button>}<a href={"https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(`${selectedPoint.latitude},${selectedPoint.longitude}`)} target="_blank" rel="noreferrer"><Navigation size={17} /> Маршрут</a></div></div>
              </div>
            </div>
          </div>
          <div className="tar-notice"><ShieldCheck size={22} /><div><strong>Уважаемые клиенты!</strong><p>При наборе воды в розлив в водоматах и в цеху обязательно регулярно мойте, дезинфицируйте и полностью просушивайте свою тару перед закрытием крышки. Если закрыть влажную или немытую бутыль, внутри появляются микробы и посторонний запах, который ошибочно принимают за запах воды.</p></div></div>
        </section>

        <section id="quality" className="section quality-section">
          <div className="quality-intro"><span className="section-kicker">Профессиональная технология</span><h2>14 ступеней<br /><em>чистой воды.</em></h2><p>В цеху на ул. Кирова, 105 работает глубокая 14-ступенчатая система очистки с минерализацией и обеззараживанием. Вода 1-й категории соответствует ГОСТ 32220-2013 и СанПиН ПМР 2.3.2.1078-09.</p><button className="text-button" onClick={() => scrollTo("journal")}>Смотреть журнал обслуживания <ArrowRight size={16} /></button></div>
          <div className="quality-steps">
            {qualityStages.map(([n, Icon, title, text]) => <div className="quality-step" key={n}><span className="step-number">{n}</span><div className="step-icon"><Icon size={19} /></div><div><h3>{title}</h3><p>{text}</p></div></div>)}
          </div>
        </section>

        <section className="section details-section">
          <div className="section-heading heading-split"><div><span className="section-kicker">Состав на этикетке</span><h2>Вода с понятным<br /><em>характером.</em></h2></div><p>Изготовитель: ИП Шойгу Т.М., г. Рыбница, ул. Кирова, 105 — напротив поликлиники.</p></div>
          <div className="details-grid">
            <div className="chemistry-card"><div className="detail-card-head"><div className="detail-icon"><Droplets size={20} /></div><div><strong>Химический состав</strong><span>Показатели, мг/л</span></div></div><div className="chemistry-grid"><div><b>до 130</b><span>Кальций (Ca)</span></div><div><b>до 65</b><span>Магний (Mg)</span></div><div><b>до 400</b><span>Бикарбонаты</span></div><div><b>до 1.5</b><span>Фториды</span></div><div><b>6.5–8.5</b><span>Уровень pH</span></div><div><b>≤ 7.0 °Ж</b><span>Общая жёсткость</span></div></div><div className="detail-foot"><span>Минерализация</span><strong>не более 1000 мг/л</strong></div></div>
            <div className="storage-card"><div className="detail-card-head"><div className="detail-icon"><ShieldCheck size={20} /></div><div><strong>Хранение и срок годности</strong><span>Сохраняйте вкус и свежесть</span></div></div><div className="storage-line"><span>Температура</span><strong>+2 °C — +20 °C</strong></div><div className="storage-line"><span>Условия</span><strong>В темноте</strong></div><div className="storage-line"><span>Срок годности</span><strong>3 месяца</strong></div><p>Дата розлива указывается на пробке. После вскрытия храните воду в прохладном месте.</p></div>
          </div>
        </section>

        <section id="about" className="brand-docs-section">
          <div className="brand-docs-mark"><img src={logoImage} alt="Логотип Источник жизни" /></div>
          <div className="brand-docs-copy">
            <span className="section-kicker">О нас · Открыто показываем</span>
            <h3>Наш цех, водоматы и доставка</h3>
            <p>Работаем для жителей Рыбницы и Каменки с 2022 года. Заводской комплекс 14-ступенчатой очистки с цифровыми датчиками TDS и pH на ул. Кирова, 105, контроль по ГОСТ 32220-2013 и сеть водоматов 24/7.</p>
            <div className="document-links">
              <button className="document-link-copy" onClick={() => setAboutOpen(true)}>О нас: технология очистки, цех и фото<small className="document-gallery-badge">14 ступеней очистки</small><ExternalLink size={14} /></button>
              <button className="document-link-copy" onClick={() => setDocumentGallery("certificates")}><FileText size={17} /><span>Сертификаты качества<small className="document-gallery-badge">Галерея документов</small></span><ExternalLink size={14} /></button>
              <button className="document-link-copy" onClick={() => setDocumentGallery("protocols")}><FileText size={17} /><span>Протоколы анализов<small className="document-gallery-badge">Галерея документов</small></span><ExternalLink size={14} /></button>
            </div>
          </div>
        </section>

        {aboutOpen && (
          <div className="modal-backdrop" onClick={() => setAboutOpen(false)}>
            <div className="support-modal partner-modal" style={{ maxWidth: "860px", maxHeight: "88vh", overflowY: "auto" }} onClick={(event) => event.stopPropagation()}>
              <button className="close-button modal-close" onClick={() => setAboutOpen(false)}><X size={20} /></button>
              <div className="modal-icon"><ShieldCheck size={25} /></div>
              <span className="section-kicker">О компании «Источник жизни»</span>
              <h2>Чистая питьевая вода с 2022 года</h2>
              <p className="partner-copy">
                Мы начали работу в 2022 году с одной главной задачи — обеспечить жителей Рыбницы и Каменского района по-настоящему чистой, мягкой и безопасной питьевой водой для всей семьи и детей. Сегодня «Источник жизни» — это собственный производственный цех на ул. Кирова, 105, 14 круглосуточных водоматов 24/7, регулярная доставка бутылей 19 л домой и в офисы, а также точки розлива в магазинах-партнёрах в сёлах Ершово, Белочь и городе Каменка.
              </p>

              <div style={{ marginTop: "16px", padding: "16px 18px", borderRadius: "14px", background: "rgba(14, 165, 233, 0.06)", border: "1px solid rgba(14, 165, 233, 0.22)", textAlign: "left" }}>
                <span className="section-kicker" style={{ display: "block", marginBottom: "6px" }}>Заводская линия · 14 ступеней очистки и цифровой контроль</span>
                <h3 style={{ margin: "0 0 10px 0", fontSize: "18px" }}>Как мы делаем каждую каплю безупречно чистой и вкусной</h3>
                <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "8px", lineHeight: 1.55, fontSize: "14px" }}>
                  <li><strong>Заводская сборка и автоматический контроль 24/7:</strong> наша линия спроектирована и смодулирована на профильном заводе. В систему встроены высокоточные цифровые датчики жёсткости (TDS) и кислотно-щелочного баланса (pH) сразу в четырёх контрольных точках — на входе воды, после блока предварительных фильтров, на пермеате после мембраны обратного осмоса и после минерализатора. Автоматика непрерывно отслеживает показатели в реальном времени.</li>
                  <li><strong>Глубокая предочистка и умягчение:</strong> вода проходит грубый механический барьер 5 микрон, сорбционный угольный фильтр и колонну с ионообменной смолой (с автоматической регенерацией солевым баком) — это полностью убирает избыточную жёсткость, соли кальция и магния (никакой накипи в чайнике), свободный хлор, ржавчину и органические примеси.</li>
                  <li><strong>Усиленный каскад тонкой фильтрации:</strong> далее поток распределяется через три пары параллельных магистральных фильтров — два фильтра 5 микрон, два прессованных угольных карбон-блока и два барьера тонкой очистки 1 микрон, доводя воду до идеальной прозрачности перед главной ступенью.</li>
                  <li><strong>Мембрана обратного осмоса и природная минерализация:</strong> промышленный обратноосмотический модуль очищает воду на молекулярном уровне, задерживая до 99,8% солей тяжёлых металлов, нитратов, бактерий и вирусов. Сразу после мембраны вода проходит через блок минерализации, насыщаясь сбалансированным комплексом полезных минералов под контролем датчиков TDS и pH.</li>
                  <li><strong>Ночное озонирование и финишная полировка:</strong> очищенная вода поступает в герметичный накопительный бак, где каждую ночь автоматически работает промышленный озонатор для 100% обеззараживания. Перед подачей на розлив вода проходит через финишный угольный постфильтр (делающий вкус мягким, свежим и кристально чистым) и мощную бактерицидную УФ-лампу прямо перед камерой розлива.</li><li><strong>Стерильность цеха, тары и открытый экран в водоматах:</strong> в производственном цехе работает бактерицидная лампа обеззараживания воздуха, а каждая 19-литровая бутыль перед заполнением проходит обязательную внутреннюю дезинфекцию озоном. В каждом уличном водомате также встроен датчик жёсткости (TDS/PPM), и его актуальные показания в реальном времени выводятся прямо на экран для покупателей. Вода соответствует ГОСТ 32220-2013 и СанПиН ПМР 2.3.2.1078-09.</li>
               
                </ul>
              </div>

              <AboutGallery />
            </div>
          </div>
        )}



        <section id="journal" className="section journal-section">
          <div className="section-heading heading-split"><div><span className="section-kicker">Прозрачность каждый день</span><h2>Журнал<br /><em>обслуживания.</em></h2></div><p>Полная картотека главного цеха и всех 13 водоматов. Даты плановых работ автоматически считаются от текущей даты.</p></div>
          <div className="journal-card"><div className="journal-card-head"><div className="journal-legend"><span><i className="legend-dot green" /> Всё актуально</span><span><CalendarDays size={15} /> Обновлено {new Date().toLocaleDateString("ru-RU")}</span></div><button className="text-button" onClick={() => { setJournalPointId(allWaterPoints[0].id); setJournalOpen(true); }}>Весь журнал <ArrowRight size={16} /></button></div><div className="journal-table"><div className="journal-row journal-header"><span>Точка</span><span>Регламент</span><span>Следующая дата</span><span>Статус</span></div>{maintenanceRows.map((row) => <button className="journal-row journal-row-button" key={row.pointId} onClick={() => { setJournalPointId(row.pointId); setJournalOpen(true); }}><span><strong>{row.point}</strong></span><span>{row.type}</span><span>{row.sanitationDate}</span><span className="journal-status"><i className="legend-dot green" /> {row.status}</span></button>)}</div></div>
        </section>

        {journalOpen && <div className="modal-backdrop" onClick={() => setJournalOpen(false)}><div className="journal-modal" onClick={(event) => event.stopPropagation()}><div className="category-modal-head"><div><span className="section-kicker">Картотека обслуживания · {maintenanceRows.length} объектов</span><h2>{journalPoint?.id === 0 ? "Главный цех и розлив" : journalPoint?.address}</h2></div><button className="close-button" onClick={() => setJournalOpen(false)}><X size={20} /></button></div><div className="journal-detail-head"><div><span className="status-pill"><span className="status-dot" /> Актуально</span><p>{journalPoint?.landmark} · {journalPoint?.hours}</p></div><div><strong>Последняя проверка</strong><span>{journalRecord?.lastDate}</span></div></div><div className="maintenance-regulations"><div><strong>Картриджи · каждые 2 месяца</strong><span>Угольные фильтры, механика 5 микрон и 1 микрон</span><b>Следующая дата: {journalRecord?.cartridgesDate}</b></div><div><strong>Мембрана обратного осмоса · каждые 3 месяца</strong><span>Промывка и плановое обслуживание мембраны</span><b>Следующая дата: {journalRecord?.membraneDate}</b></div><div><strong>Санитарная обработка · ежемесячно</strong><span>Обеззараживание накопительных ёмкостей и промывка трассы до камеры розлива сертифицированными средствами</span><b>Следующая дата: {journalRecord?.sanitationDate}</b></div><div><strong>Непрерывная защита воды и тары</strong><span>Ночное автоматическое озонирование баков, бактерицидная УФ-лампа перед розливом, озонатор тары и камеры розлива</span><b className="green-text">Работает постоянно</b></div></div><div className="journal-all-points"><h3>Все объекты картотеки</h3>{maintenanceRows.map((row) => <button key={row.pointId} className={row.pointId === journalPoint?.id ? "active" : ""} onClick={() => { setJournalPointId(row.pointId); setSelectedPoint(allWaterPoints.find((point) => point.id === row.pointId) ?? selectedPoint); }}><span>{row.point}</span><small>{row.sanitationDate} · <i className="legend-dot green" /> Актуально</small></button>)}</div></div></div>}


        <section className="section reviews-section"><div className="section-heading heading-split"><div><span className="section-kicker">Мнение покупателей</span><h2>Отзывы<br /><em>о воде.</em></h2></div><p>Спасибо, что делитесь впечатлениями. Отзывы публикуются после оценки выполненного заказа.</p></div>{publicReviews.length ? <div className="reviews-grid">{publicReviews.map((review) => <article className="review-card" key={review.id}><div className="review-stars" aria-label={`Оценка ${review.rating} из 5`}>{"★".repeat(Math.max(1, Math.min(5, review.rating)))}</div><p>{review.text}</p><small>Покупатель · {new Date(review.createdAt).toLocaleDateString("ru-RU")}</small></article>)}</div> : <p className="reviews-empty">Отзывы появятся здесь после публикации первых оценок.</p>}</section>

        <section className="support-section"><div className="support-copy"><span className="section-kicker">Спасибо, что выбираете местное</span><h2>Поддержите<br /><em>чистую воду.</em></h2><p>Чаевые доставщику или поддержка проекта помогают нам быстрее открывать новые точки и менять фильтры вовремя.</p><button className="button button-primary" onClick={() => setDonationOpen(true)}>Оставить чаевые <HeartHandshake size={17} /></button></div><div className="support-card"><CircleDollarSign size={28} /><strong>Ваш вклад — в следующую<br />чистую каплю.</strong><span>Спасибо за доверие.</span></div></section>
      </main>

      <footer className="site-footer"><div className="footer-main"><div><button className="brand footer-brand" onClick={() => scrollTo("top")}><img className="brand-logo-image" src={logoImage} alt="" /><span className="brand-copy"><strong>Источник жизни</strong><small>чистая питьевая вода</small></span></button><p>Чистая вода для Рыбницы.<br />Главный цех и розлив: ПМР, г. Рыбница,<br />ул. Кирова, 105 (напротив поликлиники)</p></div><div className="footer-col"><span>Разделы</span><button onClick={() => scrollTo("delivery")}>Доставка</button><button onClick={() => scrollTo("waterpoints")}>Водоматы</button><button onClick={() => scrollTo("quality")}>14 ступеней</button></div><div className="footer-col"><span>Заказы и связь</span><a href="tel:+37377707094">+373 777 070 94</a><a href="tel:+37368496857">068 496 857</a><a href={`mailto:${adminEmail}`}>{adminEmail}</a><small>Рыбница, ул. Кирова, 105<br />напротив поликлиники</small><div className="footer-socials"><a href="https://t.me/istochnic_ribnitsa" target="_blank" rel="noreferrer" aria-label="Telegram"><Send size={14} /></a><a href="viber://chat?number=%2B37377707094" target="_blank" rel="noreferrer" aria-label="Viber"><MessageCircle size={14} /></a><a href="https://wa.me/37377707094" target="_blank" rel="noreferrer" aria-label="WhatsApp"><MessageCircle size={14} /></a><a href="https://www.instagram.com/istochnik_zhizni_rybnitsa/" target="_blank" rel="noreferrer" aria-label="Instagram"><Instagram size={14} /></a><a href="https://www.facebook.com/profile.php?id=61595567288384" target="_blank" rel="noreferrer" aria-label="Facebook"><Facebook size={14} /></a></div></div><div className="footer-col footer-admin"><span>Приложение</span><button className="text-button install-footer-button" onClick={() => void installApp()}><Download size={14} /> Установить приложение на телефон</button></div></div><div className="footer-bottom"><span>© 2026 Источник жизни</span><span>На рынке питьевой воды с 2022 года • Главный цех: г. Рыбница, ул. Кирова, 105 • Доставка по Рыбнице, Каменке и району</span><span>ГОСТ 32220-2013 · СанПиН ПМР 2.3.2.1078-09</span></div></footer>

      {partnerOpen && <div className="modal-backdrop" onClick={() => setPartnerOpen(null)}><div className="support-modal partner-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setPartnerOpen(null)}><X size={20} /></button><div className="modal-icon">{partnerOpen === "business" ? <ShoppingBag size={25} /> : <FileText size={25} />}</div><span className="section-kicker">Партнёрское предложение</span><h2>{partnerOpen === "business" ? <>Вода для<br /><em>вашего бизнеса.</em></> : <>Льготная вода<br /><em>для учреждений.</em></>}</h2><div className="partner-copy">{partnerOpen === "business" ? <><p><strong>Для продуктовых магазинов Рыбницы, Каменки и района:</strong> бесплатная установка пищевых накопительных баков с краником объёмом 100–200 л и поставка воды в розлив под реализацию без предоплаты. Закачка выполняется сертифицированным транспортом, расчёт — по факту продажи при следующем завозе.</p><p>Для офисов, кафе и предприятий — вода 19 л, чай, кофе, сладости и кулеры. Оплата: договор, безналичный расчёт, наличные или QR-код. Предоставляем полный пакет документов: СЭС и налоговая.</p></> : <><p><strong>30 руб./шт. от 2 бутылей.</strong> Специальная льготная цена на доставку питьевой воды 19 л для госучреждений и организаций.</p><p>Официальный договор, безналичный расчёт перечислением, сертификаты качества СЭС и полный пакет закрывающих документов для бухгалтерии.</p></>}</div><p className="partner-email">Для отправки реквизитов на договор и официальных заявок: <a href={`mailto:${adminEmail}`}>{adminEmail}</a></p><form className="inquiry-form" onSubmit={handlePartnerInquiry}><label>Имя<input required name="partnerName" placeholder="Как к вам обращаться?" /></label><label>Название организации / магазина<input required name="partnerOrganization" placeholder="Организация" /></label><label>Город / село<input required name="partnerCity" placeholder="Рыбница, Каменка или район" /></label><label>Телефон<input required name="partnerPhone" placeholder="+373 777 070 94" /></label><label>Комментарий<textarea name="partnerComment" rows={2} placeholder="Объём, адрес, удобное время связи" /></label><button className="button button-primary" type="submit" disabled={inquiryState !== "idle"}>{inquiryState === "sending" ? "Отправляем…" : inquiryState === "saved" ? "Заявка отправлена" : "Отправить заявку"} <ArrowRight size={16} /></button>{inquiryState === "saved" && <small role="status">Заявка сохранена. Оператор свяжется с вами.</small>}{inquiryError && <small className="order-submit-error" role="alert">{inquiryError}</small>}</form></div></div>}

      {documentGallery && <div className="modal-backdrop" onClick={() => setDocumentGallery(null)}><div className="document-modal" onClick={(event) => event.stopPropagation()}><div className="category-modal-head"><div><span className="section-kicker">Галерея документов</span><h2>{documentGallery === "certificates" ? "Сертификаты качества" : "Протоколы анализов"}</h2></div><button className="close-button" onClick={() => setDocumentGallery(null)}><X size={20} /></button></div><div className="document-gallery">{documentPhotos[documentGallery].length ? documentPhotos[documentGallery].map((photo, index) => <div className="document-photo" key={photo}>{photo.startsWith("data:application/pdf") ? <object data={photo} type="application/pdf" aria-label="PDF-документ" /> : <img src={photo} alt="Скан документа" />}{adminAuthenticated && <button onClick={() => removeDocumentPhoto(documentGallery, index)}><X size={14} /></button>}</div>) : <div className="document-empty"><FileText size={30} /><strong>Документы будут добавлены через админ-панель</strong><span>Загрузите свежие сканы — они появятся в этом окне.</span></div>}</div></div></div>}

      {pointViewer && <PhotoLightbox {...pointViewer} onClose={() => setPointViewer(null)} />}
      {categoryOpen && <div className="modal-backdrop" onClick={() => setCategoryOpen(null)}><div className="category-modal" onClick={(event) => event.stopPropagation()}><div className="category-modal-head"><div><span className="section-kicker">Каталог · {categoryOpen.subtitle}</span><h2>{categoryOpen.title}</h2></div><button className="close-button" onClick={() => setCategoryOpen(null)}><X size={20} /></button></div><div className="category-feed">{categoryOpen.products.map((product) => <article className="feed-product" key={product.id}><div className="photo-placeholder">{(product.photoUrls?.[0] || product.photoUrl) ? <img src={product.photoUrls?.[0] || product.photoUrl} alt="" /> : <span>Место<br />для фото</span>}</div><div className="feed-product-copy"><h3>{product.title}</h3><p>{product.description}</p><strong>{product.priceText ?? formatPrice(product.price)}</strong></div><button className="button button-primary feed-add" onClick={() => openProduct(product)}>{product.price === 0 ? product.id === "cooler-request" ? "Уточнить наличие и модели" : product.id === "professional-request" ? "Уточнить наличие и расчет" : "Оставить заявку" : "В корзину"} <ArrowRight size={15} /></button></article>)}</div></div></div>}

      {promoOpen && <div className="modal-backdrop" onClick={() => setPromoOpen(false)}><div className="support-modal info-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setPromoOpen(false)}><X size={20} /></button><div className="modal-icon"><Sparkles size={25} /></div><span className="section-kicker">Акции и условия доставки</span><h2>Выгодная вода<br /><em>для всей семьи.</em></h2><div className="info-list"><p><strong>30 руб./шт.</strong> — вода 19 л с доставкой при заказе от 3 бутылей на один адрес.</p><p><strong>35 руб./шт.</strong> — вода 19 л с доставкой с обменом тары при заказе 1–2 бутылей.</p><p><strong>График:</strong> Пн–Пт 9:00–18:00, Сб 10:00–16:00, Вс — выходной.</p></div><button className="button button-primary" onClick={() => setPromoOpen(false)}>Понятно <Check size={16} /></button></div></div>}

      {scheduleOpen && <div className="modal-backdrop" onClick={() => setScheduleOpen(false)}><div className="support-modal info-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setScheduleOpen(false)}><X size={20} /></button><div className="modal-icon"><Clock3 size={25} /></div><span className="section-kicker">График работы</span><h2>Когда мы<br /><em>на связи.</em></h2><div className="schedule-card"><strong>Цех и доставка</strong><span>Пн–Пт · 9:00–18:00</span><span>Сб · 10:00–16:00</span><span>Вс · выходной</span></div><div className="schedule-card is-open"><strong>Сеть водоматов</strong><span>Круглосуточно · 24/7</span></div><button className="button button-primary" onClick={() => setScheduleOpen(false)}>Закрыть <Check size={16} /></button></div></div>}

      {inquiryType && <div className="modal-backdrop" onClick={() => setInquiryType(null)}><div className="support-modal inquiry-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setInquiryType(null)}><X size={20} /></button><div className="modal-icon"><Phone size={25} /></div><span className="section-kicker">Заявка в Telegram</span><h2>{inquiryType === "professional" ? "Расчёт системы" : "Подобрать кулер"}</h2><p>Оставьте имя и телефон — оператор свяжется с вами и уточнит наличие, модели или тип объекта.</p><form onSubmit={handleInquiry} className="inquiry-form"><label>Имя<input required name="inquiryName" placeholder="Как к вам обращаться?" /></label><label>Телефон<input required name="inquiryPhone" placeholder="+373 777 070 94" /></label>{inquiryType === "professional" && <label>Тип объекта<select name="objectType" defaultValue="Дом"><option>Дом</option><option>Квартира</option><option>Кофейня</option><option>Ресторан</option><option>Производство</option><option>Офис</option></select></label>}<label>Комментарий<textarea name="inquiryComment" rows={3} placeholder="Модель, количество людей или пожелания" /></label><button className="button button-primary" type="submit" disabled={inquiryState !== "idle"}>{inquiryState === "sending" ? "Отправляем…" : inquiryState === "saved" ? "Заявка отправлена" : "Отправить заявку"} <ArrowRight size={16} /></button>{inquiryState === "saved" && <small role="status">Заявка сохранена. Оператор свяжется с вами.</small>}{inquiryError && <small className="order-submit-error" role="alert">{inquiryError}</small>}</form></div></div>}

      {cartOpen && <div className="drawer-backdrop" onClick={() => setCartOpen(false)}><aside className="cart-drawer" onClick={(event) => event.stopPropagation()}><div className="drawer-head"><div><span className="section-kicker">Ваш заказ</span><h2>Корзина <span>{cartCount}</span></h2></div><button className="close-button" onClick={() => setCartOpen(false)}><X size={20} /></button></div><div className="cart-contact-row"><a href="tel:+37377707094"><Phone size={14} /> +373 777 070 94</a><a href="https://t.me/istochnic_ribnitsa" target="_blank" rel="noreferrer"><Send size={14} /></a><a href="viber://chat?number=%2B37377707094" target="_blank" rel="noreferrer"><MessageCircle size={14} /></a><a href="https://wa.me/37377707094" target="_blank" rel="noreferrer"><MessageCircle size={14} /></a><a href="https://www.instagram.com/istochnik_zhizni_rybnitsa/" target="_blank" rel="noreferrer"><Instagram size={14} /></a><a href="https://www.facebook.com/profile.php?id=61595567288384" target="_blank" rel="noreferrer"><Facebook size={14} /></a></div>{orderDone ? <div className="order-success"><div className="success-icon"><Check size={27} /></div><h3>Заказ отправлен</h3>{activeOrder ? <div className="active-order-card"><strong>Заказ №{activeOrder.id}</strong><span className={`customer-order-status customer-order-status-${activeOrder.status === "Принят" ? "accepted" : activeOrder.status === "Отправлен" ? "sent" : activeOrder.status === "Выполнен" ? "done" : "new"}`}>{activeOrder.status === "Новый" ? "Ожидайте, ваш заказ обрабатывается." : activeOrder.status === "Принят" ? "Ваш заказ принят, ожидайте звонка курьера." : activeOrder.status === "Отправлен" ? "Ваш заказ отправлен, ожидайте курьера." : "Ваш заказ выполнен, оставьте оценку либо отзыв."}</span><a href="tel:+37377707094">Диспетчер: +373 777 070 94</a>{activeOrder.status === "Выполнен" && !reviewSent && <button className="text-button" onClick={() => setReviewDialogOpen(true)}>Оставить оценку и отзыв</button>}</div> : <p>Заказ сохранён в базе. Номер и статус появятся после ответа сервера.</p>}{activeOrder && <div className="order-contact-links"><strong>Написать дополнительный комментарий менеджеру</strong><a href="https://t.me/istochnic_ribnitsa" target="_blank" rel="noreferrer">Telegram</a><a href="viber://chat?number=%2B37377707094" target="_blank" rel="noreferrer">Viber</a><a href="https://wa.me/37377707094" target="_blank" rel="noreferrer">WhatsApp</a><a href="https://www.instagram.com/istochnik_zhizni_rybnitsa/" target="_blank" rel="noreferrer">Instagram</a><a href="https://www.facebook.com/profile.php?id=61595567288384" target="_blank" rel="noreferrer">Facebook</a></div>}<button className="button button-primary" onClick={() => { setOrderDone(false); setCartOpen(false); }}>Вернуться к покупкам</button></div> : cart.length === 0 ? <div className="empty-cart"><ShoppingBag size={42} /><h3>В корзине пока пусто</h3><p>Добавьте воду или аксессуары — мы всё подготовим.</p><button className="button button-primary" onClick={() => { setCartOpen(false); scrollTo("delivery"); }}>Выбрать воду <ArrowRight size={16} /></button></div> : <><div className="cart-items">{cart.map((item) => <div className="cart-item" key={item.id} data-product-id={item.id}><div className={`cart-item-icon ${item.tone}`}><item.icon size={18} /></div><div className="cart-item-info"><strong>{item.title}</strong><span>{formatPrice(item.price)} · {item.unit}</span><div className="quantity"><button type="button" aria-label={`Уменьшить количество: ${item.title}`} disabled={item.id === "water-30" && item.quantity <= minimumQuantity(item.id)} title={item.id === "water-30" ? PROMO_HINT : undefined} onClick={() => updateQuantity(item.id, -1)}><Minus size={13} /></button><b data-testid="cart-quantity">{item.quantity}</b><button type="button" aria-label={`Увеличить количество: ${item.title}`} onClick={() => updateQuantity(item.id, 1)}><Plus size={13} /></button></div>{item.id === "water-30" && <small className="water-promo-hint">{PROMO_HINT}</small>}<button type="button" className="cart-remove-item" aria-label={`Удалить из корзины: ${item.title}`} onClick={() => setCart((current) => current.filter((entry) => entry.id !== item.id))}>Удалить</button></div><strong className="cart-item-total">{formatPrice(item.price * item.quantity)}</strong></div>)}</div><form className="checkout-form" onSubmit={handleOrder}>{orderHistory.length > 0 && <button type="button" className="text-button" onClick={repeatLastOrder}>Повторить прошлый заказ</button>}{containers.required && containerChoice === "new" && <div className="water-container-cost" data-testid="container-cost"><span>Дополнительная тара: {containers.newQuantity} × 200 руб.</span><strong>{formatPrice(containers.surcharge)}</strong></div>}<div className="checkout-total"><span>Итого{containers.surcharge > 0 ? " (с тарой)" : ""}</span><strong data-testid="checkout-total">{formatPrice(cartTotal)}</strong></div><div className="form-grid"><label>Имя<input required name="name" defaultValue={customerProfile.name} placeholder="Как к вам обращаться?" /></label><label>Телефон<input required name="phone" defaultValue={customerProfile.phone} placeholder="0 (555) 00-00-00" /></label></div><label>Район<select name="district" defaultValue="Центр"><option>Центр</option><option>Вальченко</option><option>Вершигоры</option><option>Сахкамень</option><option>Балка</option><option>Другой район</option></select></label><label>Адрес доставки<input required name="address" defaultValue={customerProfile.address} placeholder="Улица, дом, квартира" /></label><label>Оплата<select name="payment" defaultValue="Наличными курьеру / в цеху"><option>Наличными курьеру / в цеху</option><option>Перевод по реквизитам</option><option disabled>Банковский QR — скоро</option></select></label><label>Комментарий<textarea name="comment" rows={2} maxLength={3400} value={orderComment} onChange={(event) => setOrderComment(event.target.value)} placeholder="Домофон, удобное время, обмен тары..." /></label>{containers.required && <fieldset className="water-container-choice" data-testid="container-choice"><legend>Есть пустая бутыль 19 л на обмен?</legend><label><input type="radio" name="containerChoice" value="exchange" required checked={containerChoice === "exchange"} onChange={() => setContainerChoice("exchange")} /><span>Да, есть оборотная тара на обмен</span></label><label><input type="radio" name="containerChoice" value="new" required checked={containerChoice === "new"} onChange={() => setContainerChoice("new")} /><span>Нет, нужна новая бутыль (+200 руб. за тару)</span></label><small>Выбор относится ко всем {containers.waterQuantity} бутылям воды по цене обмена. Без обмена — 200 руб. за каждую недостающую бутыль; стоимость включается в итог.</small>{containers.coveredQuantity > 0 && <small>В корзине уже есть тара для {containers.coveredQuantity} шт. воды. При выборе «Нет» она оплачивается по цене каталога, без повторной доплаты; 200 руб. добавляются только за недостающие бутыли.</small>}<small>Позиция «Первый заказ: вода 19 л + новая бутыль» уже включает тару — доплата за неё не начисляется.</small></fieldset>}<button className="button button-primary checkout-submit" type="submit" disabled={orderSending}>{orderSending ? "Отправляем..." : <>Отправить заказ <ArrowRight size={16} /></>}</button><small className="secure-note"><ShieldCheck size={14} /> Данные отправляются оператору для подтверждения заказа.</small>{orderSendError && <small className="order-submit-error" role="alert">{orderSendError}</small>}</form></>}</aside></div>}

      {reviewDialogOpen && activeOrder?.status === "Выполнен" && !reviewSent && <div className="modal-backdrop" onClick={() => setReviewDialogOpen(false)}><div className="support-modal order-review-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setReviewDialogOpen(false)}><X size={20} /></button><div className="modal-icon">★</div><span className="section-kicker">Заказ №{activeOrder.id}</span><h2>Ваш заказ выполнен!</h2><p>Оставьте, пожалуйста, оценку (1–5 звёзд) и отзыв</p><form className="order-review-form" onSubmit={handleReviewSubmit}><div className="star-rating" role="group" aria-label="Оценка заказа от 1 до 5 звёзд">{[1, 2, 3, 4, 5].map((star) => <button type="button" key={star} onClick={() => setReviewRating(star)} aria-label={`${star} звёзд`} aria-pressed={reviewRating === star}>{star <= reviewRating ? "★" : "☆"}</button>)}</div><textarea required value={reviewText} onChange={(event) => setReviewText(event.target.value)} placeholder="Ваш отзыв" rows={4} /><button className="button button-primary" type="submit" disabled={reviewSending}>{reviewSending ? "Отправляем…" : "Отправить отзыв"}</button>{reviewError && <small className="admin-login-error" role="alert">{reviewError}</small>}</form></div></div>}
      {donationOpen && <div className="modal-backdrop" onClick={() => setDonationOpen(false)}><div className="support-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setDonationOpen(false)}><X size={20} /></button><div className="modal-icon"><HeartHandshake size={25} /></div><span className="section-kicker">Поддержать проект</span><h2>Оставить чаевые<br /><em>доставщику.</em></h2><p>Сейчас можно перевести по номеру телефона. QR и платёжный шлюз подключим позже.</p><div className="requisites"><span>Номер карты / телефона</span><strong>+373 777 070 94</strong><small>Получатель: «Источник жизни»</small></div><div className="qr-placeholder"><div className="qr-pattern">▦</div><span>QR для перевода<br /><small>будет доступен после подключения банка</small></span></div><button className="button button-primary" onClick={() => setDonationOpen(false)}>Понятно, спасибо <Check size={16} /></button></div></div>}

      {adminLoginOpen && <div className="modal-backdrop" onClick={() => setAdminLoginOpen(false)}><div className="support-modal admin-login-modal" onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setAdminLoginOpen(false)}><X size={20} /></button><div className="modal-icon"><Settings2 size={24} /></div><span className="section-kicker">Закрытый раздел</span><h2>Вход в<br /><em>админку.</em></h2><form className="inquiry-form" onSubmit={handleAdminLogin}><label>Логин<input required value={adminLogin} onChange={(event) => setAdminLogin(event.target.value)} /></label><label>Пароль<input required type="password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} /></label><button className="button button-primary" type="submit">Войти <ArrowRight size={16} /></button>{adminLoginError && <small className="admin-login-error">{adminLoginError}</small>}</form></div></div>}

      {adminAuthenticated && adminOpen && <div className="modal-backdrop" onClick={() => setAdminOpen(false)}><div className="support-modal admin-modal" data-testid="admin-panel" onPointerDown={() => { if (soundEnabled && notificationAudio.current?.state !== "running") void unlockNotificationSound(); }} onClick={(event) => event.stopPropagation()}><button className="close-button modal-close" onClick={() => setAdminOpen(false)}><X size={20} /></button><div className="modal-icon"><Settings2 size={24} /></div><span className="section-kicker">Командный доступ</span><h2>Управление<br /><em>сайтом.</em></h2><div className="admin-visit-stats"><article className="admin-stat-card"><strong>{siteVisitStats.todayViews.toLocaleString("ru-RU")}</strong><span>Просмотров за сегодня</span></article><article className="admin-stat-card"><strong>{siteVisitStats.todayUnique.toLocaleString("ru-RU")}</strong><span>Уникальных посетителей за сегодня</span></article><article className="admin-stat-card"><strong>{siteVisitStats.totalViews.toLocaleString("ru-RU")}</strong><span>Всего просмотров</span></article></div>{newOrderAlerts.length > 0 && <section className="admin-order-alert" data-testid="admin-new-order-banner" role="status" aria-live="polite"><strong>{newOrderAlerts.length === 1 ? `Новый заказ №${newOrderAlerts[0].id}` : `Новых заказов: ${newOrderAlerts.length}`}</strong><div className="admin-order-alert-actions"><a data-testid="admin-open-new-order" href={`/admin?order=${newOrderAlerts[0].id}`} onClick={(event) => { event.preventDefault(); openAdminOrder(newOrderAlerts[0].id); }}>Открыть новый заказ</a>{newOrderAlerts.slice(1).map(order => <a key={order.id} href={`/admin?order=${order.id}`} onClick={(event) => { event.preventDefault(); openAdminOrder(order.id); }}>№{order.id}</a>)}<button type="button" className="text-button" data-testid="admin-dismiss-new-order" onClick={() => setNewOrderAlerts([])} aria-label="Скрыть уведомление о новых заказах">Скрыть <X size={14} /></button></div></section>}{targetAdminOrderId !== null && <div className="admin-order-target-status" data-testid="admin-order-target-status" role="status">{incomingOrdersError ? "Не удалось открыть заказ: обновите список или повторите позже." : !ordersReady ? "Загружаем выбранный заказ…" : `Заказ №${targetAdminOrderId} не найден в доступном списке.`}<button type="button" className="text-button" onClick={() => setTargetAdminOrderId(null)}>Закрыть</button></div>}<div className="admin-tabs"><button className={adminTab === "home" ? "active" : ""} onClick={() => setAdminTab("home")}>Настройки сайта</button><button className={adminTab === "orders" ? "active" : ""} onClick={() => { setAdminTab("orders"); void loadIncomingOrders(); }}>Входящие заказы <b>{incomingOrders.filter((order) => order.status === "Новый").length}</b></button><button className={adminTab === "reviews" ? "active" : ""} onClick={() => { setAdminTab("reviews"); void loadAdminReviews(); }}>Отзывы и оценки <b>{adminReviews.filter((review) => (review.status ?? "На проверке") === "На проверке").length}</b></button><button className={adminTab === "partners" ? "active" : ""} onClick={() => setAdminTab("partners")}>Магазины-партнёры <b>{adminTab === "partners" ? "✓" : null}</b></button><button type="button" className={adminTab === "gallery" ? "active" : ""} onClick={() => setAdminTab("gallery")}>Фото цеха</button><button type="button" className={adminTab === "water-points" ? "active" : ""} onClick={() => setAdminTab("water-points")}>Водоматы</button></div>{adminTab === "orders" && <div className="admin-orders-panel"><div className="admin-panel-head"><strong>Все заказы и заявки</strong><button className="text-button" onClick={() => void loadIncomingOrders()}>Обновить <ArrowRight size={14} /></button></div>{incomingOrdersError && <small className="admin-login-error" role="alert">{incomingOrdersError}</small>}{incomingOrders.length === 0 ? (!incomingOrdersError && <p className="admin-empty">{ordersReady ? "Заказов пока нет." : "Загружаем заказы…"}</p>) : incomingOrders.map((order) => <article className="admin-order" key={order.id} id={`admin-order-${order.id}`} data-order-id={order.id} data-highlighted={highlightedOrderId === order.id} tabIndex={-1} aria-label={`Заказ №${order.id}`}><div><strong>{order.customerName || "Без имени"}</strong><small>№{order.id} · {new Date(order.createdAt).toLocaleString("ru-RU")} · {order.type}</small><small>{adminOrderPhoneHref(order.phone) ? <a className="admin-order-phone" href={adminOrderPhoneHref(order.phone)!}>{order.phone}</a> : (order.phone || "—")} · {order.address || order.organization || order.city || "—"}</small></div><div className="admin-order-items">{(order.items ?? []).map((item, index) => <span key={`${order.id}-${index}`}>{item.title} × {item.quantity}</span>)}</div><div className="admin-order-actions"><b>{Number(order.total).toLocaleString("ru-RU")} ₽</b><button className={`order-status ${order.status === "Принят" ? "accepted" : order.status === "Отправлен" ? "sent" : order.status === "Выполнен" ? "done" : "new"}`} onClick={() => void updateIncomingOrder(order.id)} disabled={order.status === "Выполнен" || pendingStatusOrderIds.includes(order.id)}>{order.status}</button></div><div className="admin-order-copy"><button type="button" className="courier-copy-button" onClick={() => void copyCourierOrder(order)}><Copy size={15} /> Скопировать для курьера</button>{courierCopyFeedback?.orderId === order.id && <small role="status" aria-live="polite" className="courier-copy-feedback">{courierCopyFeedback.message}</small>}</div></article>)}</div>}{adminTab === "reviews" && <div className="admin-orders-panel"><div className="admin-panel-head"><strong>Отзывы клиентов</strong><button className="text-button" onClick={() => void loadAdminReviews()}>Обновить <ArrowRight size={14} /></button></div>{reviewAdminError && <small className="admin-login-error" role="alert">{reviewAdminError}</small>}<label className="admin-field">Фильтр отзывов<select value={reviewFilter} onChange={(event) => setReviewFilter(event.target.value as "all" | ReviewModerationStatus)}><option value="all">Все отзывы</option><option value="На проверке">На модерации</option><option value="Опубликован">Опубликованные</option><option value="Скрыт">Скрытые</option></select></label>{adminReviews.filter((review) => reviewFilter === "all" || (review.status ?? "На проверке") === reviewFilter).length === 0 ? <p className="admin-empty">Отзывов пока нет.</p> : adminReviews.filter((review) => reviewFilter === "all" || (review.status ?? "На проверке") === reviewFilter).map((review) => <article className="admin-review" key={review.id}><div className="admin-review-heading"><strong>Заказ №{review.orderId ?? "—"}</strong><span className={`admin-review-status ${review.status === "Опубликован" ? "published" : review.status === "Скрыт" ? "hidden" : "pending"}`}>{review.status ?? "На проверке"}</span></div><div className="review-stars" aria-label={`Оценка ${review.rating} из 5`}>{"★".repeat(Math.max(1, Math.min(5, review.rating)))}</div><p>{review.text}</p><small>{review.customerName || "Покупатель"} · {new Date(review.createdAt).toLocaleString("ru-RU")}</small><div className="admin-review-actions"><button className="button button-primary" disabled={reviewBusyIds.includes(review.id)} onClick={() => void setReviewModeration(review.id, "Опубликован")}>Опубликовать на сайте</button><button className="button button-ghost" disabled={reviewBusyIds.includes(review.id)} onClick={() => void setReviewModeration(review.id, "Скрыт")}>Скрыть</button><button className="text-button" disabled={reviewBusyIds.includes(review.id)} onClick={() => void removeAdminReview(review.id)}>Удалить</button></div></article>)}</div>}{adminTab === "partners" && <PartnerStoresAdminPanel />}{adminTab === "gallery" && <AboutGalleryAdmin />}{adminTab === "water-points" && <WaterPointPhotosAdmin points={allWaterPoints.map(point => ({ key: photoKeyForPoint(point), address: point.address, landmark: point.landmark })).filter((point, index, points) => points.findIndex(other => other.key === point.key) === index)} photosByPoint={pointPhotos} ready={pointPhotosReady} unavailable={pointPhotosUnavailable} onSaved={onPointPhotosSaved} />}{adminTab === "home" && adminMode === "home" ? <><p>Управляйте сайтом и получайте уведомления о новых невыполненных заказах только на этом устройстве.</p><div className="admin-notification-tools"><button type="button" className="button button-ghost" data-testid="admin-enable-sound" onClick={enableNotificationSound}><Volume2 size={15} /> {soundEnabled && soundReady ? "Звук включён — проверить" : "Включить/проверить звук уведомлений"}</button>{soundEnabled && <button type="button" className="text-button" data-testid="admin-disable-sound" onClick={() => { setSoundEnabled(false); orderNotificationSettings.current.soundEnabled = false; saveAdminAlertPreference("istochnik-admin-alert-sound", false); setSoundMessage(""); }}>Выключить звук</button>}<button type="button" className="button button-ghost" data-testid="admin-enable-desktop-notifications" onClick={() => void requestDesktopNotifications()}><Bell size={15} /> {desktopNotifications && typeof Notification !== "undefined" && Notification.permission === "granted" ? "Уведомления разрешены — проверить разрешение" : "Разрешить уведомления на рабочий стол"}</button>{desktopNotifications && <button type="button" className="text-button" data-testid="admin-disable-desktop-notifications" onClick={() => { setDesktopNotifications(false); orderNotificationSettings.current.desktopNotifications = false; saveAdminAlertPreference("istochnik-admin-alert-desktop", false); setDesktopMessage(""); }}>Выключить уведомления</button>}</div><small className="admin-alert-help" data-testid="admin-alert-status" role="status">{soundMessage || (soundEnabled && !soundReady ? "Для звука подтвердите воспроизведение кнопкой в этой вкладке. " : "")}{desktopMessage || (typeof Notification === "undefined" ? "Системные уведомления не поддерживаются этим браузером. " : Notification.permission === "denied" ? "Уведомления заблокированы в настройках браузера. " : "")}</small><small className="admin-alert-help">Проверка новых заказов — каждые 5 секунд, в том числе в фоновой вкладке, пока браузер выполняет страницу. При возврате список обновляется сразу. В закрытом или замороженном браузере оповещения не работают; звук и системные уведомления зависят от разрешений браузера и настроек ОС.</small><div className="admin-action-grid"><button onClick={() => setAdminMode("point")}><MapPin size={18} /><strong>Добавить новый адрес водомата</strong><small>Точка сразу появится на карте, в списке адресов и журнале</small></button><button onClick={() => setAdminMode("product")}><ShoppingBag size={18} /><strong>Добавить/редактировать товар с фото</strong><small>Выбор любого из 8 разделов каталога</small></button></div><label className="admin-field">Текст акции<input defaultValue="Вода 19 л по 30 руб. от 3 бутылей" /></label><label className="admin-field">Рабочая почта для реквизитов<input value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} type="email" /></label><label className="admin-field">Google Search Console — код подтверждения<input value={googleVerification} onChange={(event) => setGoogleVerification(event.target.value)} placeholder="Вставьте content-код или полный meta-тег" /></label><label className="admin-field">ID пикселя Meta (Facebook) — необязательно<input type="text" inputMode="numeric" maxLength={20} value={metaPixelId} onChange={(event) => setMetaPixelId(event.target.value.replace(/\D/g, "").slice(0, 20))} placeholder="Например, 123456789012345" /></label><div className="admin-doc-upload"><strong>Документы для публичных окон</strong><label className="admin-upload">Загрузить фото сертификата<input type="file" accept="image/*,.pdf" multiple onChange={(event) => uploadDocumentPhotos("certificates", event.target.files)} /></label><label className="admin-upload">Загрузить фото протокола анализов<input type="file" accept="image/*,.pdf" multiple onChange={(event) => uploadDocumentPhotos("protocols", event.target.files)} /></label><div className="admin-photo-list">{(["certificates", "protocols"] as const).flatMap((kind) => documentPhotos[kind].map((photo, index) => <div key={photo}>{photo.startsWith("data:application/pdf") ? <object data={photo} type="application/pdf" aria-label="PDF-документ" /> : <img src={photo} alt="Загруженный документ" />}<button onClick={() => removeDocumentPhoto(kind, index)}><X size={12} /></button></div>))}</div></div>{adminPhotoName && <small className="admin-saved">Выбрано фото: {adminPhotoName}</small>}{adminSaved && <small className="admin-saved">Изменения сохранены в базе.</small>}<button className="button button-primary" onClick={saveAdminSettings}>Сохранить настройки <Check size={16} /></button><button className="text-button" onClick={async () => { endAdminSession(); await fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined); }}>Выйти из админки</button></> : adminMode === "point" ? <form className="inquiry-form" onSubmit={addWaterPoint}><span className="section-kicker">Новый адрес водомата</span><label>Адрес<input required value={newPointAddress} onChange={(event) => setNewPointAddress(event.target.value)} placeholder="Например, ул. Кирова, 120" /></label><label>Ориентир<input value={newPointLandmark} onChange={(event) => setNewPointLandmark(event.target.value)} placeholder="Магазин, остановка или учреждение" /></label><div className="form-grid"><label>Широта<input required name="pointLatitude" type="number" step="any" min="-90" max="90" placeholder="47.768950" /></label><label>Долгота<input required name="pointLongitude" type="number" step="any" min="-180" max="180" placeholder="29.010250" /></label></div><small>Маршрут будет открыт строго по этим цифровым координатам.</small><button className="button button-primary" type="submit">Добавить точку <Check size={16} /></button><button className="text-button" type="button" onClick={() => setAdminMode("home")}>Назад</button></form> : <form className="inquiry-form" onSubmit={addCatalogProduct}><span className="section-kicker">{editingProductId ? "Редактировать товар" : "Новый товар с фото"}</span><label>Существующий товар для редактирования<select value={editingProductId ?? ""} onChange={(event) => { const id = event.target.value; const found = catalogCategories.flatMap((category) => category.products.map((item) => ({ item, categoryId: category.id }))).find(({ item }) => item.id === id); if (found) editCatalogProduct(found.item, found.categoryId); }}>{editingProductId ? null : <option value="">Новый товар</option>}{catalogCategories.flatMap((category) => category.products.map((item) => <option key={item.id} value={item.id}>{item.title}</option>))}</select></label><label>Раздел<select value={newProductCategory} onChange={(event) => setNewProductCategory(event.target.value)}>{catalogCategories.map((category) => <option key={category.id} value={category.id}>{category.title}</option>)}</select></label><label>Название<input required value={newProductTitle} onChange={(event) => setNewProductTitle(event.target.value)} placeholder="Название товара" /></label><label>Описание товара<textarea required value={newProductDescription} onChange={(event) => setNewProductDescription(event.target.value)} rows={3} placeholder="Краткое описание товара" /></label><label>Цена<input type="number" min="0" step="0.5" value={newProductPrice} onChange={(event) => setNewProductPrice(event.target.value)} placeholder="Цена в рублях" /></label><label className="admin-upload">Фото товара (до 4 шт.)<input type="file" accept="image/*" multiple disabled={productBusy} onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void selectProductPhotos(files); }} /></label>{newProductPhotos.length > 0 && <div className="admin-photo-list">{newProductPhotos.map((photo, index) => <div key={`${photo}-${index}`}><img src={photo} alt={`Фото товара ${index + 1}`} /><button type="button" onClick={() => setNewProductPhotos((photos) => photos.filter((_, i) => i !== index))}><X size={12} /></button></div>)}</div>}<label className="admin-field"><span>Наличие</span><input type="checkbox" checked={newProductInStock} onChange={(event) => setNewProductInStock(event.target.checked)} /> В наличии</label>{productError && <small className="admin-login-error" role="alert">{productError}</small>}<button className="button button-primary" type="submit" disabled={productBusy}>{productBusy ? "Обрабатываем…" : editingProductId ? "Сохранить товар" : "Добавить товар"} <Check size={16} /></button><button className="text-button" type="button" onClick={() => setAdminMode("home")}>Назад</button></form>}</div></div>}
    </div>
  );
}
