/* build: 2027-01-01 23:03 — نسخة الملاحة 3D */
/* إعدادات خرائط المجد */
window.MJD_CONFIG = {
  /* خريطة داكنة مجانية بدون مفتاح: خريطة الشوارع + فلتر داكن في CSS */
  tiles: [
    'https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
  ],
  tileFallback: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  /* سيرفر البلاغات الحية (Supabase Edge Function) */
  api: 'https://lqsfohecdodmfmahfbjj.supabase.co/functions/v1/maps',
  /* مزامنة النقط والأصوات — المفتاح العام (publishable) آمن للنشر مع RLS */
  sb: {
    url: 'https://lqsfohecdodmfmahfbjj.supabase.co',
    key: 'sb_publishable_g9eveZb7xJU1dzShUi8Nmw_rpcmbiyH'
  }
};
