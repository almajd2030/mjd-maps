/* خرائط المجد — محرك حساب المسافة والاتجاه والتنبيه.
   ملف مستقل بيشتغل في المتصفح وفي الاختبار (Node). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MJDEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var R = 6371000;

  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }

  /* المسافة بالأمتار */
  function haversine(a, b) {
    var dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLon / 2);
    var h = s1 * s1 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * s2 * s2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* اتجاه من أ إلى ب بالدرجات (0 = شمال) */
  function bearing(a, b) {
    var y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    var x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
            Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  /* أصغر فرق زاوية */
  function angleDiff(a, b) {
    var d = Math.abs(((a - b) % 360 + 540) % 360 - 180);
    return d;
  }

  var T_FAR = 500;      // أول تنبيه
  var T_NEAR = 200;     // تنبيه تاني
  var RESET = 650;      // بعد كده نسمح بالتنبيه تاني لو رجع لنفس النقطة
  var HEADING_TOL = 72; // لو ماشي أسرع من ٢٥ كم/س ننبّه على النقط اللي قدام بس
  var MIN_SPEED_FOR_HEADING = 25;

  /* fired: كائن فيه {500:true, 200:true} لسه محفوظ للنقطة دي */
  function evaluate(point, pos, fired) {
    var d = haversine(pos, point);
    if (d > RESET) return { distance: d, reset: true, events: [] };

    var brg = bearing(pos, point);
    var speed = pos.speedKmh || 0;
    var headingKnown = pos.heading !== null && pos.heading !== undefined && !isNaN(pos.heading);
    var ahead = true;
    if (speed >= MIN_SPEED_FOR_HEADING && headingKnown) {
      ahead = angleDiff(brg, pos.heading) <= HEADING_TOL;
    }

    var events = [];
    if (ahead) {
      if (d <= T_NEAR) {
        if (!fired[200]) events.push(200);
        if (!fired[500]) events.push(500);   // ما ينفعش يعدّي ٥٠٠ من غير ما ينبّه
      } else if (d <= T_FAR) {
        if (!fired[500]) events.push(500);
      }
    }
    return { distance: d, bearing: brg, ahead: ahead, reset: false, events: events };
  }

  /* حالة النقطة المعروضة */
  function stateOf(point, confirmations) {
    var c = confirmations || 0;
    if (c >= 2) return 'confirmed';
    if (point.source_kind === 'osm' || point.state === 'mapped') return 'mapped';
    if (point.precision === 'approx') return 'approx';
    return 'pending';
  }

  return {
    haversine: haversine,
    bearing: bearing,
    angleDiff: angleDiff,
    evaluate: evaluate,
    stateOf: stateOf,
    T_FAR: T_FAR, T_NEAR: T_NEAR, RESET: RESET
  };
});
