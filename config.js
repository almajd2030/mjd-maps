/* إعدادات خرائط المجد */
window.MJD_CONFIG = {
  /* خريطة داكنة مجانية بدون مفتاح: خريطة الشوارع + فلتر داكن في CSS */
  tiles: [
    'https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
  ],
  tileFallback: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  sb: null
};
