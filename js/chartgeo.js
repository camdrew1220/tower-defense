// chartgeo.js: the geography of the battle-select chart. Mercator projection,
// the coastlines (decoded from chartgeo-data.js), and everything that sits on
// them: battle sites, the campaign routes, ports, rivers, mountains and names.
// No drawing here (chartdesk.js draws), so Node tests can check that every
// route keeps to the sea.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var RAW = isNode ? require("./chartgeo-data.js") : (window.EE && window.EE.chartgeoData) || [];

  // The chart's frame: the Atlantic off the Azores to the Levant, the
  // Sahara's edge to the Skagerrak.
  var VIEW = { lon0: -26, lon1: 42, lat0: 60.5, lat1: 28 };

  function merc(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); }
  var Y0 = merc(VIEW.lat0), Y1 = merc(VIEW.lat1);
  var LON_RAD = (VIEW.lon1 - VIEW.lon0) * Math.PI / 180;
  var ASPECT = LON_RAD / (Y0 - Y1); // width / height of the map area

  // [lon, lat] to 0..1 across the map area (y down).
  function project(lon, lat) {
    return { x: (lon - VIEW.lon0) / (VIEW.lon1 - VIEW.lon0), y: (Y0 - merc(lat)) / (Y0 - Y1) };
  }

  var rings = RAW.map(function (s) {
    var a = s.split(","), out = [], x = 0, y = 0;
    for (var i = 0; i < a.length; i += 2) { x += +a[i]; y += +a[i + 1]; out.push([x / 100, y / 100]); }
    return out;
  });

  // Even-odd point in polygon over every ring (lakes are not cut out).
  function isLand(lon, lat) {
    var inside = false;
    for (var r = 0; r < rings.length; r++) {
      var p = rings[r];
      for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
        if ((p[i][1] > lat) !== (p[j][1] > lat) && lon < (p[j][0] - p[i][0]) * (lat - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
      }
    }
    return inside;
  }

  // Where each battle was fought (the crossed swords), where its miniature
  // stands (in open water) and which side its name goes.
  var SITES = {
    nile: { site: [30.08, 31.33], piece: [30.0, 32.15], label: "below", date: "1 Aug. 1798", numeral: "I", place: "Aboukir Bay" },
    copenhagen: { site: [12.64, 55.7], piece: [11.2, 55.95], label: "right", date: "2 Apr. 1801", numeral: "II", place: "King\u2019s Deep" },
    trafalgar: { site: [-6.03, 36.18], piece: [-7.4, 36.05], label: "left", date: "21 Oct. 1805", numeral: "III", place: "Cape Trafalgar", grand: true }
  };

  // The campaign's courses, battle to battle, by way of the sea.
  var ROUTES = [
    { from: "nile", to: "copenhagen", via: "by Gibraltar & the Channel", points: [
      [30.0, 31.75], [28.4, 32.6], [25.6, 34.45], [22.0, 35.25], [18.5, 35.8], [15.6, 35.9], [13.2, 36.7], [11.65, 37.45],
      [9.4, 38.35], [5.5, 38.15], [1.6, 37.75], [-1.4, 36.55], [-3.6, 36.15], [-5.6, 35.96], [-7.2, 36.35], [-9.55, 36.75],
      [-10.05, 38.7], [-10.0, 41.0], [-10.05, 43.35], [-7.6, 45.6], [-5.9, 48.2], [-4.9, 49.35], [-2.6, 50.0], [0.0, 50.3],
      [1.45, 51.0], [2.4, 51.9], [3.1, 53.3], [4.9, 55.1], [7.2, 57.15], [9.3, 57.85], [10.9, 57.95], [11.55, 57.05],
      [11.95, 56.5], [12.35, 56.24], [12.58, 56.1], [12.65, 55.97], [12.74, 55.76]
    ] },
    { from: "copenhagen", to: "trafalgar", via: "north about Scotland", points: [
      [12.74, 55.76], [12.67, 55.98], [12.635, 56.06], [12.52, 56.135], [12.15, 56.42], [11.8, 56.95], [11.45, 57.5], [10.6, 58.05], [8.5, 57.85], [6.8, 57.7], [4.6, 58.45],
      [1.0, 59.2], [-2.0, 59.66], [-4.5, 59.35], [-7.6, 58.8], [-9.5, 57.0], [-11.2, 54.4], [-11.6, 51.5], [-11.7, 47.0],
      [-11.3, 42.0], [-10.2, 38.0], [-9.4, 36.6], [-8.0, 36.35], [-6.6, 36.05]
    ] }
  ];

  // Catmull-Rom through the points: a smooth course, sampled finely.
  function smoothCourse(pts, per) {
    per = per || 8;
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (var k = 0; k < per; k++) {
        var t = k / per, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(function (c) {
          return 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3);
        }));
      }
    }
    out.push(pts[pts.length - 1].slice());
    return out;
  }

  // Seaports and capitals of the day: [name, lon, lat, kind, label side].
  var PORTS = [
    ["London", -0.12, 51.5, "capital", "r"], ["Portsmouth", -1.09, 50.8, "port", "b"], ["Plymouth", -4.14, 50.37, "port", "b"],
    ["Yarmouth", 1.73, 52.6, "port", "r"], ["Dublin", -6.26, 53.35, "port", "l"], ["Edinburgh", -3.19, 55.95, "port", "r"],
    ["Brest", -4.49, 48.39, "port", "r"], ["Paris", 2.35, 48.86, "capital", "r"], ["Ferrol", -8.23, 43.48, "port", "r"],
    ["Lisbon", -9.14, 38.72, "capital", "r"], ["Cadiz", -6.29, 36.53, "port", "t"], ["Gibraltar", -5.35, 36.14, "port", "r"],
    ["Madrid", -3.7, 40.42, "capital", "r"], ["Cartagena", -0.98, 37.6, "port", "r"], ["Toulon", 5.93, 43.12, "port", "b"],
    ["Genoa", 8.93, 44.41, "port", "t"], ["Leghorn", 10.31, 43.55, "port", "r"], ["Rome", 12.5, 41.9, "capital", "r"],
    ["Naples", 14.27, 40.85, "port", "r"], ["Palermo", 13.36, 38.12, "port", "t"], ["Valletta", 14.51, 35.9, "port", "b"],
    ["Venice", 12.33, 45.44, "port", "t"], ["Vienna", 16.37, 48.2, "capital", "r"], ["Corfu", 19.92, 39.62, "port", "l"],
    ["Constantinople", 28.98, 41.01, "capital", "r"], ["Smyrna", 27.14, 38.42, "port", "r"], ["Alexandria", 29.92, 31.2, "port", "l"],
    ["Acre", 35.07, 32.93, "port", "r"], ["Copenhagen", 12.57, 55.68, "capital", "b"], ["Elsinore", 12.6, 56.03, "port", "t"],
    ["Amsterdam", 4.9, 52.37, "port", "r"], ["Hamburg", 9.99, 53.55, "port", "r"], ["Berlin", 13.4, 52.52, "capital", "r"],
    ["Stockholm", 18.07, 59.33, "capital", "r"], ["St. Petersburg", 30.3, 59.94, "capital", "r"], ["Algiers", 3.06, 36.75, "port", "b"],
    ["Tunis", 10.18, 36.8, "port", "b"], ["Tripoli", 13.19, 32.89, "port", "b"], ["Cairo", 31.24, 30.04, "port", "r"],
    ["Warsaw", 21.01, 52.23, "capital", "r"], ["Cape St. Vincent", -8.99, 37.02, "cape", "l"], ["C. Finisterre", -9.27, 42.88, "cape", "l"],
    ["Ushant", -5.1, 48.46, "cape", "l"], ["Minorca", 4.1, 39.95, "island", "r"], ["Malta", 14.42, 35.88, "island", "l"]
  ];

  // Names written on the sea and the land: [text, lon, lat, size, angle (deg), kind, spacing].
  // kind: ocean, sea, gulf (italic, sea ink) or nation, region, isle (upright, land ink).
  var NAMES = [
    ["ATLANTIC", -19.0, 47.2, 30, -4, "ocean", 0.42], ["OCEAN", -18.2, 45.2, 30, -4, "ocean", 0.42],
    ["or Western Ocean", -18.6, 44.0, 13, -4, "gulf", 0.05],
    ["Bay of Biscay", -5.2, 45.4, 13, -12, "gulf", 0.08], ["The Channel", -3.2, 49.75, 10, -10, "gulf", 0.06],
    ["GERMAN OCEAN", 3.6, 55.9, 15, -18, "sea", 0.3], ["or North Sea", 3.9, 55.15, 10.5, -18, "gulf", 0.05],
    ["Irish Sea", -5.0, 53.75, 9.5, -70, "gulf", 0.04], ["BALTIC", 17.8, 55.6, 11.5, -22, "sea", 0.3],
    ["MEDITERRANEAN", 19.4, 33.45, 17, 0, "sea", 0.42], ["SEA", 27.0, 33.45, 12, 0, "sea", 0.35],
    ["Gulf of Lyons", 4.3, 42.55, 9.5, 0, "gulf", 0.05], ["TYRRHENIAN SEA", 12.1, 39.75, 9.5, -35, "sea", 0.2],
    ["IONIAN SEA", 18.6, 37.7, 10, 0, "sea", 0.25], ["ARCHIPELAGO", 25.2, 37.8, 8.5, -52, "sea", 0.15],
    ["Gulf of Venice", 15.8, 42.85, 9, -38, "gulf", 0.05], ["BLACK SEA", 34.4, 43.4, 13, -6, "sea", 0.35],
    ["Gulf of Sidra", 18.7, 31.15, 8.5, 0, "gulf", 0.05], ["LEVANT", 33.2, 33.6, 9.5, 0, "sea", 0.3],
    ["Cattegat", 11.25, 57.3, 7.5, -60, "gulf", 0.04],
    ["FRANCE", 2.4, 46.7, 17, 0, "nation", 0.5], ["SPAIN", -3.9, 39.6, 17, 0, "nation", 0.5],
    ["PORTUGAL", -8.0, 39.9, 8.5, -78, "nation", 0.28], ["ENGLAND", -1.6, 52.4, 10, -55, "nation", 0.3],
    ["SCOTLAND", -4.2, 56.95, 8.5, -20, "nation", 0.28], ["IRELAND", -8.0, 53.1, 10, -30, "nation", 0.3],
    ["GERMANY", 10.6, 51.0, 13, 0, "nation", 0.45], ["HOLLAND", 5.75, 52.1, 7.5, -60, "nation", 0.2],
    ["DENMARK", 9.15, 56.25, 7, -80, "nation", 0.18], ["NORWAY", 8.9, 60.0, 9, 0, "nation", 0.35],
    ["SWEDEN", 14.6, 58.2, 10.5, -60, "nation", 0.35], ["POLAND", 19.6, 51.5, 12, 0, "nation", 0.45],
    ["HUNGARY", 19.8, 47.0, 10.5, 0, "nation", 0.4], ["ITALY", 12.6, 43.1, 11, -48, "nation", 0.45],
    ["TURKEY in EUROPE", 23.8, 42.2, 9.5, 0, "nation", 0.22], ["NATOLIA", 33.6, 39.0, 13, 0, "nation", 0.45],
    ["RUSSIA", 24.8, 55.0, 12, 0, "nation", 0.45], ["SYRIA", 37.3, 34.6, 8.5, -70, "nation", 0.3],
    ["EGYPT", 27.6, 28.95, 11, 0, "nation", 0.45], ["BARBARY", 3.0, 29.6, 19, 0, "nation", 0.6],
    ["MOROCCO", -6.6, 31.4, 9, -20, "nation", 0.3], ["ALGIERS", 3.0, 34.5, 8, 0, "nation", 0.25],
    ["TUNIS", 9.0, 33.4, 7.5, -70, "nation", 0.2], ["TRIPOLI", 14.4, 30.8, 8.5, 0, "nation", 0.3],
    ["ARABIA", 38.6, 29.4, 9, 0, "nation", 0.3], ["CRIM TARTARY", 34.2, 45.25, 6.5, 0, "region", 0.12],
    ["Sicily", 14.1, 37.5, 7.5, 0, "isle", 0.05], ["Sardinia", 9.0, 40.0, 7.5, -80, "isle", 0.05],
    ["Corsica", 9.05, 42.2, 6.5, -80, "isle", 0.05], ["Candia", 24.6, 35.22, 7, 0, "isle", 0.05],
    ["Cyprus", 33.2, 35.1, 7, 0, "isle", 0.05], ["Majorca", 2.95, 39.62, 6.5, 0, "isle", 0.04],
    ["Madeira", -16.95, 33.25, 7, 0, "isle", 0.05], ["Canary Is.", -15.6, 29.2, 7, 0, "isle", 0.05],
    ["Azores", -24.2, 37.65, 7, 0, "isle", 0.05]
  ];

  // Mountain ranges, as lines the hills are drawn along: [lon, lat]... and a size.
  var MOUNTAINS = [
    { s: 1.15, pts: [[5.8, 44.1], [6.6, 45.0], [7.2, 45.9], [8.3, 46.4], [9.8, 46.5], [11.4, 46.85], [13.0, 46.55], [14.6, 46.6], [16.0, 47.2]] },
    { s: 0.95, pts: [[-1.6, 43.0], [0.0, 42.75], [1.4, 42.6], [2.6, 42.45]] },
    { s: 0.8, pts: [[-7.2, 42.9], [-5.6, 43.05], [-4.0, 43.05], [-2.6, 43.0]] },
    { s: 0.75, pts: [[-6.6, 40.25], [-5.2, 40.3], [-3.8, 40.85], [-2.6, 41.15]] },
    { s: 0.85, pts: [[-5.0, 37.0], [-3.6, 37.05], [-2.4, 37.25]] },
    { s: 0.8, pts: [[8.6, 44.35], [10.2, 44.2], [11.8, 43.75], [13.1, 42.75], [14.2, 41.75], [15.4, 40.75], [16.1, 39.6], [16.1, 38.5]] },
    { s: 1.0, pts: [[-9.0, 30.7], [-7.2, 31.25], [-5.2, 32.1], [-3.8, 33.0], [-2.0, 33.6], [0.4, 34.4], [2.8, 35.5], [5.0, 35.6], [7.0, 35.6]] },
    { s: 0.85, pts: [[19.2, 49.4], [21.2, 49.35], [23.0, 48.75], [24.4, 47.95], [25.6, 46.8], [25.9, 45.7], [24.4, 45.45], [22.6, 45.3]] },
    { s: 0.75, pts: [[22.6, 43.3], [24.0, 42.85], [25.6, 42.75], [26.8, 42.75]] },
    { s: 0.7, pts: [[15.6, 44.6], [17.0, 43.8], [18.6, 43.0], [19.8, 42.4], [21.1, 40.3], [21.5, 39.2]] },
    { s: 0.9, pts: [[29.6, 37.25], [31.6, 36.95], [33.6, 37.0], [35.4, 37.4], [37.2, 38.0]] },
    { s: 1.0, pts: [[37.4, 44.0], [39.2, 43.5], [40.8, 43.1], [42.2, 42.6]] },
    { s: 0.7, pts: [[2.4, 44.6], [3.0, 45.4], [3.1, 45.9]] },
    { s: 0.55, pts: [[6.0, 46.8], [6.8, 47.6], [7.1, 48.4]] },
    { s: 0.6, pts: [[12.4, 50.4], [14.0, 50.75], [15.8, 50.6], [17.0, 50.1]] },
    { s: 0.65, pts: [[-5.4, 56.8], [-4.4, 57.1], [-3.4, 57.0]] },
    { s: 0.75, pts: [[6.6, 59.4], [7.6, 60.0], [8.6, 60.4]] },
    { s: 0.55, pts: [[33.9, 28.6], [34.3, 29.4]] },
    { s: 0.5, pts: [[35.8, 33.6], [36.2, 34.3], [36.6, 34.9]] },
    { s: 0.55, pts: [[22.0, 38.5], [22.3, 37.5]] }
  ];

  // The great rivers, roughly.
  var RIVERS = [
    [[30.75, 27.6], [30.9, 28.4], [31.1, 29.2], [31.25, 30.05], [31.15, 30.35]],
    [[31.15, 30.35], [30.85, 30.75], [30.55, 31.1], [30.42, 31.42]],
    [[31.15, 30.35], [31.3, 30.8], [31.6, 31.2], [31.82, 31.46]],
    [[8.5, 47.95], [10.0, 48.4], [12.1, 49.0], [14.3, 48.3], [16.4, 48.2], [17.7, 47.8], [19.05, 47.5], [18.9, 46.0], [19.0, 45.3], [20.4, 44.8], [21.3, 44.8], [22.5, 44.6], [23.5, 43.8], [25.5, 43.7], [27.0, 44.1], [28.1, 45.4], [29.6, 45.2]],
    [[7.6, 47.56], [7.75, 48.5], [8.45, 49.0], [8.27, 50.0], [7.6, 50.36], [7.0, 50.9], [6.8, 51.2], [6.1, 51.85], [4.2, 51.95]],
    [[-1.6, 51.7], [-0.5, 51.45], [0.6, 51.5]],
    [[4.0, 48.4], [2.35, 48.86], [1.2, 49.3], [0.25, 49.45]],
    [[4.0, 46.0], [3.0, 47.3], [1.9, 47.9], [0.7, 47.4], [-0.5, 47.4], [-2.1, 47.27]],
    [[1.4, 43.6], [-0.57, 44.85], [-1.05, 45.55]],
    [[-2.0, 40.5], [-4.0, 39.86], [-6.5, 39.65], [-8.4, 39.45], [-9.05, 38.8]],
    [[-3.8, 43.0], [-1.6, 42.0], [-0.9, 41.65], [0.4, 41.1], [0.85, 40.72]],
    [[-2.6, 41.8], [-4.7, 41.5], [-6.7, 41.1], [-8.6, 41.15]],
    [[-3.0, 38.0], [-4.8, 37.9], [-6.0, 37.4], [-6.35, 36.82]],
    [[7.4, 44.8], [8.6, 45.1], [10.0, 45.05], [11.5, 45.0], [12.45, 44.95]],
    [[6.6, 46.4], [5.5, 45.9], [4.85, 45.75], [4.8, 44.3], [4.65, 43.5]],
    [[14.3, 50.4], [12.4, 51.8], [11.6, 52.4], [10.0, 53.55], [8.85, 53.85]],
    [[19.0, 50.0], [21.0, 52.2], [18.6, 53.0], [18.9, 54.3]],
    [[17.0, 51.1], [15.2, 52.4], [14.55, 53.4]],
    [[30.5, 50.45], [33.5, 48.5], [35.1, 47.8], [33.5, 46.7], [32.4, 46.58]],
    [[39.0, 51.5], [40.5, 49.0], [40.0, 47.3], [39.4, 47.15]],
    [[26.5, 49.2], [28.2, 48.1], [29.6, 46.85], [30.2, 46.4]]
  ];

  var api = {
    VIEW: VIEW, ASPECT: ASPECT, project: project, merc: merc, rings: rings, isLand: isLand,
    SITES: SITES, ROUTES: ROUTES, smoothCourse: smoothCourse, PORTS: PORTS, NAMES: NAMES,
    MOUNTAINS: MOUNTAINS, RIVERS: RIVERS
  };
  if (isNode) module.exports = api;
  else (window.EE = window.EE || {}).chartgeo = api;
})();
