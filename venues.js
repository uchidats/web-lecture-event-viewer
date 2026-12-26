/** 共通会場マスター。空配列 / null は未調査。仕様: docs/venue-master.md */
const venueMaster = {
  "tokyo-international-forum": {
    "venueId": "tokyo-international-forum",
    "name": "東京国際フォーラム",
    "city": "千代田区",
    "prefecture": "東京都",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "東京国際フォーラム 東京都 千代田区"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [],
      "hotels": []
    }
  },
  "pacifico-yokohama": {
    "venueId": "pacifico-yokohama",
    "name": "パシフィコ横浜",
    "city": "横浜市",
    "prefecture": "神奈川県",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "パシフィコ横浜 神奈川県 横浜市"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [],
      "hotels": []
    }
  },
  "kyoto-international-conference-center": {
    "venueId": "kyoto-international-conference-center",
    "name": "国立京都国際会館",
    "city": "京都市",
    "prefecture": "京都府",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "国立京都国際会館 京都府 京都市"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [
        {
          "name": "京都駅",
          "access": "地下鉄烏丸線で約20分、徒歩5分",
          "durationMinutes": {
            "min": 25,
            "max": 25
          },
          "preferred": true,
          "reason": "会場周辺は宿が少ない。最寄りの国際会館駅まで乗り換えなし",
          "sourceUrl": "https://www.icckyoto.or.jp/access/getting_here/",
          "verifiedAt": "2026-12-26"
        }
      ],
      "hotels": []
    }
  },
  "osaka-international-convention-center": {
    "venueId": "osaka-international-convention-center",
    "name": "大阪国際会議場",
    "city": "大阪市",
    "prefecture": "大阪府",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "大阪国際会議場 大阪府 大阪市"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [
        {
          "name": "大阪駅",
          "access": "バスで約15分、下車すぐ",
          "durationMinutes": {
            "min": 15,
            "max": 15
          },
          "reason": "大阪シティバス・中之島ループバスで会場前まで",
          "sourceUrl": "https://www.gco.co.jp/visitor/access/",
          "verifiedAt": "2026-12-26"
        }
      ],
      "hotels": []
    }
  },
  "kobe-international-conference-center": {
    "venueId": "kobe-international-conference-center",
    "name": "神戸国際会議場",
    "city": "神戸市",
    "prefecture": "兵庫県",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "神戸国際会議場 兵庫県 神戸市"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [
        {
          "name": "三宮駅",
          "access": "ポートライナーで約10分、市民広場駅から徒歩",
          "durationMinutes": null,
          "preferred": true,
          "reason": "会場周辺は宿が少ない。市民広場駅まで乗り換えなし",
          "sourceUrl": "https://kobe-cc.jp/ja/visitors/access/",
          "verifiedAt": "2026-12-26"
        }
      ],
      "hotels": []
    }
  },
  "fukuoka-international-congress-center": {
    "venueId": "fukuoka-international-congress-center",
    "name": "福岡国際会議場",
    "city": "福岡市",
    "prefecture": "福岡県",
    "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": {
      "searchQuery": "福岡国際会議場 福岡県 福岡市"
    },
    "access": {
      "nearestStations": [],
      "shinkansenStations": [],
      "airports": [],
      "transportModes": [],
      "taxiEstimate": null,
      "morningCrowdingNotes": []
    },
    "accommodation": {
      "recommendedAreas": [],
      "hotels": []
    }
  },
  "new-orleans-convention-center": {
    "venueId": "new-orleans-convention-center",
    "name": "Ernest N. Morial Convention Center",
    "city": "New Orleans", "prefecture": "Louisiana", "country": "米国",
    "timeZone": "America/Chicago",
    "googleMaps": { "searchQuery": "Ernest N. Morial Convention Center New Orleans" },
    "access": { "nearestStations": [], "shinkansenStations": [], "airports": [], "transportModes": [], "taxiEstimate": null, "morningCrowdingNotes": [] },
    "accommodation": { "recommendedAreas": [], "hotels": [] }
  },
  "suntec-singapore": {
    "venueId": "suntec-singapore",
    "name": "Suntec Singapore Convention & Exhibition Centre",
    "city": "Singapore", "prefecture": "Singapore", "country": "シンガポール共和国",
    "timeZone": "Asia/Singapore",
    "googleMaps": { "searchQuery": "Suntec Singapore Convention & Exhibition Centre Singapore" },
    "access": { "nearestStations": [], "shinkansenStations": [], "airports": [], "transportModes": [], "taxiEstimate": null, "morningCrowdingNotes": [] },
    "accommodation": { "recommendedAreas": [], "hotels": [] }
  },
  "toranomon-hills-forum": {
    "venueId": "toranomon-hills-forum",
    "name": "虎ノ門ヒルズフォーラム",
    "city": "東京都", "prefecture": "東京都", "country": "日本",
    "timeZone": "Asia/Tokyo",
    "googleMaps": { "searchQuery": "虎ノ門ヒルズフォーラム 東京都" },
    "sourceUrl": "https://convention.jtbcom.co.jp/fujiretina/",
    "verifiedAt": "2026-10-05",
    "access": { "nearestStations": [], "shinkansenStations": [], "airports": [], "transportModes": [], "taxiEstimate": null, "morningCrowdingNotes": [] },
    "accommodation": { "recommendedAreas": [], "hotels": [] }
  },
  "messe-wien": {
    "venueId": "messe-wien",
    "name": "Messe Wien Exhibition & Congress Center",
    "city": "Vienna", "prefecture": "Vienna", "country": "オーストリア",
    "timeZone": "Europe/Vienna",
    "googleMaps": { "searchQuery": "Messe Wien Exhibition Congress Center Vienna" },
    "access": { "nearestStations": [], "shinkansenStations": [], "airports": [], "transportModes": [], "taxiEstimate": null, "morningCrowdingNotes": [] },
    "accommodation": { "recommendedAreas": [], "hotels": [] }
  }
};

const eventTimeFormatters = new Map();
function getTimeZoneFormatter(timeZone) {
  // Accept named IANA identifiers only, never numeric UTC offsets.
  if (typeof timeZone !== "string" || !timeZone.includes("/") || /^Etc\/GMT[+-]/.test(timeZone)) return null;
  try {
    if (!eventTimeFormatters.has(timeZone)) eventTimeFormatters.set(timeZone, new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }));
    return eventTimeFormatters.get(timeZone);
  } catch { return null; }
}

function getZonedTimeParts(timestamp, formatter) {
  return Object.fromEntries(formatter.formatToParts(new Date(timestamp))
    .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
}

function zonedPartsTimestamp(parts) {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

// Resolve a local wall-clock time using offsets derived from Intl on the surrounding dates.
// Nonexistent or repeated DST wall-clock times have no unique instant: leave them unconverted.
function localTimeToInstant(dateTimestamp, hour, minute, formatter) {
  const wallTime = dateTimestamp + (hour * 60 + minute) * 60000;
  const offsets = new Set();
  for (const hours of [-36, -12, 0, 12, 36]) {
    const probe = wallTime + hours * 3600000;
    offsets.add(zonedPartsTimestamp(getZonedTimeParts(probe, formatter)) - probe);
  }
  const candidates = [...offsets].map(offset => wallTime - offset)
    .filter(instant => zonedPartsTimestamp(getZonedTimeParts(instant, formatter)) === wallTime);
  return candidates.length === 1 ? candidates[0] : null;
}

function parseEventDate(value) {
  const match = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? timestamp : null;
}

function getEventJapanTimes(event) {
  const venue = getEventVenue(event);
  const country = venue?.country || event.cityCountry?.split(/[/／]/)[1]?.trim();
  const timeZone = event.timeZone || venue?.timeZone;
  if (country === "日本" || timeZone === "Asia/Tokyo" ||
    (event.region !== "海外" && event.conferenceRegion !== "international")) return [];
  const formatter = getTimeZoneFormatter(timeZone);
  const japanFormatter = getTimeZoneFormatter("Asia/Tokyo");
  const time = typeof event.time === "string" && event.time.match(/^\s*(\d{1,2}):(\d{2})\s*[-–〜～]\s*(\d{1,2}):(\d{2})(?:\s*[（(]現地時間[）)])?\s*$/);
  const startDate = parseEventDate(event.date);
  const endDate = parseEventDate(event.endDate || event.date);
  if (!formatter || !time || startDate === null || endDate === null || endDate < startDate || endDate - startDate > 366 * 86400000) return [];
  const [, startHour, startMinute, endHour, endMinute] = time.map(Number);
  if (startHour > 23 || startMinute > 59 || endHour > 24 || endMinute > 59 || (endHour === 24 && endMinute !== 0)) return [];
  const rows = [];
  for (let date = startDate; date <= endDate; date += 86400000) {
    const overnight = endHour * 60 + endMinute < startHour * 60 + startMinute;
    const start = localTimeToInstant(date, startHour, startMinute, formatter);
    const end = localTimeToInstant(date + (overnight ? 86400000 : 0), endHour, endMinute, formatter);
    if (start === null || end === null || end < start) return [];
    const label = instant => {
      const parts = getZonedTimeParts(instant, japanFormatter);
      const dayDifference = (Date.UTC(parts.year, parts.month - 1, parts.day) - date) / 86400000;
      const prefix = dayDifference === 0 ? "" : dayDifference === 1 ? "翌" : dayDifference === -1 ? "前日" :
        dayDifference > 0 ? `${dayDifference}日後 ` : `${-dayDifference}日前 `;
      return `${prefix}${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
    };
    rows.push({ date: new Date(date).toISOString().slice(0, 10), text: `${label(start)} - ${label(end)}（日本時間）` });
  }
  return rows;
}

function getEventVenue(event) {
  return Object.hasOwn(venueMaster, event.venueId) ? venueMaster[event.venueId] : null;
}

// イベント固有の部屋名や配信併記を保持する。
function getEventVenueName(event) {
  const names = Array.isArray(event.venues) ? event.venues.filter(v=>v && typeof v.name==='string' && v.name.trim()).map(v=>v.name.trim()) : [];
  if (names.length) return names.join('、');
  return event.venue || getEventVenue(event)?.name || "";
}

// Display only: classification, region labels and Maps queries retain their existing rules.
function getEventCityDisplay(event) {
  const cityCountry = typeof event.cityCountry === "string" ? event.cityCountry.trim() : "";
  const [city, legacyCountry] = cityCountry.split(/[/／]/).map(part => part.trim());
  const country = getEventVenue(event)?.country?.trim() || legacyCountry;
  const domestic = country === "日本" || (!country && event.region && event.region !== "海外");
  return {
    label: domestic ? "開催都市" : "開催都市・国",
    value: (domestic ? city : cityCountry) || getEventVenueName(event)
  };
}

// 表示専用。フィルターや学会分類に使う region / conferenceRegion は変更しない。
function getEventVenueRegionLabel(event) {
  const masterCountry = getEventVenue(event)?.country;
  const legacyCountry = typeof event.cityCountry === "string"
    ? event.cityCountry.split(/[/／]/)[1]?.trim()
    : "";
  const country = (typeof masterCountry === "string" && masterCountry.trim()) || legacyCountry;
  const region = event.region || "";
  if (country === "日本" || (region !== "海外" && event.conferenceRegion !== "international")) {
    const master = getEventVenue(event);
    const rawCity = (event.cityCountry || '').split(/[/／]/)[0].trim();
    const city = (/未定|不明|要確認/.test(rawCity) ? '' : rawCity.replace(/[（(].*?[）)]/g, '').trim()) || master?.city || '';
    const prefecture = master?.prefecture || (rawCity.match(/[（(]([^）)]+[都道府県])[）)]/) || [])[1] || '';
    const normalized = value => value.normalize('NFKC').replace(/[\s　]/g, '').replace(/[市区町村府県]$/, '').replace(/^東京都$/, '東京');
    const venue = normalized(getEventVenueName(event));
    const hints = [city, prefecture].filter(Boolean);
    if (hints.some(value => normalized(value) && venue.includes(normalized(value)))) return '';
    return city ? normalized(city) : prefecture;
  }
  // 地域名や未確認の文字列を国名として表示しない。
  if (!country || /未定|要確認|不明/.test(country) || ["欧州", "アジア", "海外"].includes(country)) {
    return '';
  }
  return country === "シンガポール共和国" ? "シンガポール" : country;
}
