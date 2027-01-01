/* إعدادات خرائط المجد */
window.MJD_CONFIG = {
  /* خريطة داكنة مجانية بدون أي مفتاح: Esri Dark Gray (أساس + أسماء الشوارع) */
  tiles: [
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
  ],
  tileFallback: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  sb: null
};
