import type { CountryEditorial, CountryIndexEntry } from "./types";

let indexPromise: Promise<CountryIndexEntry[]> | null = null;
let indexCache: CountryIndexEntry[] | null = null;

/**
 * Loads and caches the static Natural Earth 1:10M (China POV) country index once per session.
 */
export async function loadCountriesIndex(): Promise<CountryIndexEntry[]> {
  if (indexCache) return indexCache;
  if (!indexPromise) {
    indexPromise = fetch("/data/countries-index.json")
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load countries index (${res.status})`);
        return res.json() as Promise<{ countries: CountryIndexEntry[] }>;
      })
      .then((data) => {
        indexCache = data.countries;
        return data.countries;
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

export const geographyZh: Record<string, string> = {
  Africa: "非洲",
  Americas: "美洲",
  Antarctica: "南极洲",
  Asia: "亚洲",
  Europe: "欧洲",
  "North America": "北美洲",
  Oceania: "大洋洲",
  "Seven seas (open ocean)": "七大洋（公海）",
  "South America": "南美洲",
  "Australia and New Zealand": "澳大利亚和新西兰",
  Caribbean: "加勒比地区",
  "Central America": "中美洲",
  "Central Asia": "中亚",
  "Eastern Africa": "东非",
  "Eastern Asia": "东亚",
  "Eastern Europe": "东欧",
  Melanesia: "美拉尼西亚",
  Micronesia: "密克罗尼西亚",
  "Middle Africa": "中非",
  "Northern Africa": "北非",
  "Northern America": "北美洲北部",
  "Northern Europe": "北欧",
  Polynesia: "波利尼西亚",
  "South America_sub": "南美洲",
  "South-Eastern Asia": "东南亚",
  "Southern Africa": "南部非洲",
  "Southern Asia": "南亚",
  "Southern Europe": "南欧",
  "Western Africa": "西非",
  "Western Asia": "西亚",
  "Western Europe": "西欧",
};

export const capitalRoleLabels = {
  en: {
    executive: "Executive",
    legislative: "Legislative",
    judicial: "Judicial",
    constitutional: "Constitutional",
    seat: "Seat of govt.",
    official: "Official",
  },
  zh: {
    executive: "行政首都",
    legislative: "立法首都",
    judicial: "司法首都",
    constitutional: "法定首都",
    seat: "政府驻地",
    official: "法定首都",
  },
} as const;

/**
 * Curated geographic & cultural profiles for selected countries.
 * Countries not listed here display factual Natural Earth records and external links
 * without fabricated summaries.
 */
export const countryEditorial: Record<string, CountryEditorial> = {
  CHN: {
    summaryEn:
      "Spanning the western Pacific coast to the Tibetan Plateau, China encompasses vast river basins, deserts, karst mountains, and over five millennia of continuous civilization.",
    summaryZh:
      "地处亚洲东部、太平洋西岸，西起青藏高原、东至东海之滨，拥有长江、黄河流域与丰富多样的地形地貌，孕育了数千年绵延不绝的中华文明。",
    landscapes: [
      { nameEn: "Mount Qomolangma (Everest)", nameZh: "珠穆朗玛峰", typeEn: "Himalayas", typeZh: "喜马拉雅山脉", lon: 86.925, lat: 27.9881 },
      { nameEn: "Guilin Karst & Li River", nameZh: "桂林喀斯特与漓江", typeEn: "Karst landscape", typeZh: "喀斯特地貌", lon: 110.29, lat: 25.27 },
      { nameEn: "Jiuzhaigou Valley", nameZh: "九寨沟", typeEn: "Alpine lakes", typeZh: "高山湖泊群", lon: 103.918, lat: 33.26 },
    ],
  },
  JPN: {
    summaryEn:
      "An East Asian archipelago along the Pacific Ring of Fire, shaped by volcanic peaks, forested mountains, seasonal coastlines, and a blend of ancient traditions with modern cities.",
    summaryZh:
      "位于太平洋西北部的岛国，横跨环太平洋火山带，以火山、森林山地与四季分明的海岸风光著称，兼具传统礼俗与现代都市风貌。",
    landscapes: [
      { nameEn: "Mount Fuji", nameZh: "富士山", typeEn: "Stratovolcano", typeZh: "层状火山", lon: 138.7274, lat: 35.3606 },
      { nameEn: "Yakushima Ancient Forest", nameZh: "屋久岛", typeEn: "Temperate rainforest", typeZh: "温带雨林", lon: 130.506, lat: 30.345 },
    ],
  },
  FRA: {
    summaryEn:
      "Stretching from the North Sea and Atlantic to the Mediterranean and Alps, France is noted for its diverse terroirs, river valleys, art history, and architectural heritage.",
    summaryZh:
      "西临大西洋、南濒地中海，境内涵盖平原、阿尔卑斯山地与多条重要河谷，以深厚的艺术、建筑与科学文化传统闻名于世。",
    landscapes: [
      { nameEn: "Mont Blanc", nameZh: "勃朗峰", typeEn: "Alps", typeZh: "阿尔卑斯山脉", lon: 6.8652, lat: 45.8326 },
      { nameEn: "Verdon Gorge", nameZh: "韦尔东峡谷", typeEn: "Limestone canyon", typeZh: "石灰岩峡谷", lon: 6.382, lat: 43.748 },
    ],
  },
  ITA: {
    summaryEn:
      "A Mediterranean peninsula anchored by the Alps and Apennines, Italy preserves foundational Roman, Renaissance, and maritime heritage alongside dramatic volcanic and coastal terrain.",
    summaryZh:
      "伸入地中海的亚平宁半岛国家，北依阿尔卑斯山脉，汇聚古罗马与文艺复兴时期的建筑艺术遗产，并拥有火山与漫长海岸线。",
    landscapes: [
      { nameEn: "Dolomites", nameZh: "多洛米蒂山脉", typeEn: "Alpine peaks", typeZh: "阿尔卑斯山群", lon: 11.85, lat: 46.55 },
      { nameEn: "Mount Etna", nameZh: "埃特纳火山", typeEn: "Active volcano", typeZh: "活火山", lon: 14.999, lat: 37.751 },
    ],
  },
  GBR: {
    summaryEn:
      "An island nation off northwestern Europe comprising Great Britain and Northern Ireland, shaped by maritime history, glaciated highlands, rolling lowlands, and industrial-era cities.",
    summaryZh:
      "位于欧洲西北部的岛国，由大不列颠岛与北爱尔兰组成，拥有苏格兰高地、湖区与海岸悬崖等自然景观，以及深厚的海洋与近现代科学文化史。",
    landscapes: [
      { nameEn: "Scottish Highlands & Ben Nevis", nameZh: "苏格兰高地与本尼维斯山", typeEn: "Highlands", typeZh: "高地山脉", lon: -5.0036, lat: 56.7969 },
      { nameEn: "Giant's Causeway", nameZh: "巨人之路", typeEn: "Basalt columns", typeZh: "玄武岩柱海岸", lon: -6.5116, lat: 55.2408 },
    ],
  },
  USA: {
    summaryEn:
      "Extending across central North America from the Atlantic to the Pacific, plus Alaska and Hawaii, the United States encompasses arctic tundra, deserts, prairies, canyons, and temperate rainforests.",
    summaryZh:
      "横跨北美大陆东西两岸，并包含阿拉斯加与夏威夷群岛，地理跨度涵盖极地苔原、大平原、科罗拉多大峡谷、落基山脉与热带火山岛屿。",
    landscapes: [
      { nameEn: "Grand Canyon", nameZh: "科罗拉多大峡谷", typeEn: "River gorge", typeZh: "峡谷地貌", lon: -112.1129, lat: 36.1069 },
      { nameEn: "Yellowstone Caldera", nameZh: "黄石国家公园", typeEn: "Geothermal basin", typeZh: "地热与火山盆地", lon: -110.5885, lat: 44.428 },
      { nameEn: "Denali", nameZh: "迪纳利峰", typeEn: "Alaska Range", typeZh: "阿拉斯加山脉", lon: -151.007, lat: 63.0695 },
    ],
  },
  BRA: {
    summaryEn:
      "Covering nearly half of South America, Brazil is home to the Amazon Basin—Earth's largest tropical rainforest—alongside the Pantanal wetlands, Cerrado savannas, and Atlantic coastline.",
    summaryZh:
      "占据南美洲近半面积，拥有地球上最大的热带雨林亚马孙流域、潘塔纳尔湿地、巴西高原与漫长的大西洋海岸线，生物多样性居世界前列。",
    landscapes: [
      { nameEn: "Amazon Rainforest", nameZh: "亚马孙雨林", typeEn: "Tropical basin", typeZh: "热带雨林盆地", lon: -62.2159, lat: -3.4653 },
      { nameEn: "Iguaçu Falls", nameZh: "伊瓜苏瀑布", typeEn: "Waterfall system", typeZh: "瀑布群", lon: -54.4367, lat: -25.6953 },
    ],
  },
  EGY: {
    summaryEn:
      "Linking northeastern Africa and Southwest Asia across the Sinai, Egypt centers on the fertile Nile Valley and Delta, surrounded by the Sahara Desert and ancient Pharaonic monuments.",
    summaryZh:
      "地跨非洲东北部与西奈半岛，尼罗河谷与三角洲在撒哈拉沙漠中孕育出绵延数千年的古埃及文明，至今仍保存着宏伟的金字塔与神庙遗迹。",
    landscapes: [
      { nameEn: "Nile River Valley", nameZh: "尼罗河谷", typeEn: "River valley", typeZh: "大河冲积谷地", lon: 31.1342, lat: 29.9792 },
      { nameEn: "White Desert", nameZh: "白沙漠", typeEn: "Chalk karst", typeZh: "白垩岩荒漠", lon: 28.02, lat: 27.28 },
    ],
  },
  AUS: {
    summaryEn:
      "A continent-sized nation surrounded by the Indian and Pacific Oceans, featuring arid outback plateaus, ancient monoliths, eucalyptus forests, and the Great Barrier Reef.",
    summaryZh:
      "四面环海的大洋洲大陆国家，内陆分布着广袤的红土高原与荒漠，东部有大分水岭，东北沿海则绵延着世界最大的珊瑚礁系统——大堡礁。",
    landscapes: [
      { nameEn: "Great Barrier Reef", nameZh: "大堡礁", typeEn: "Coral reef system", typeZh: "珊瑚礁生态系统", lon: 147.6992, lat: -18.2871 },
      { nameEn: "Uluru", nameZh: "乌鲁鲁", typeEn: "Sandstone monolith", typeZh: "砂岩巨石", lon: 131.0369, lat: -25.3444 },
    ],
  },
  IND: {
    summaryEn:
      "Occupying most of the Indian subcontinent from the Himalayas to the Indian Ocean, India spans alpine glaciers, the Indo-Gangetic Plain, monsoon coasts, and deep linguistic and cultural diversity.",
    summaryZh:
      "位于南亚次大陆主体，北起喜马拉雅雪山，南至印度洋岬角，涵盖恒河平原、德干高原与季风海岸，拥有极为多元的语言、宗教与历史建筑遗产。",
    landscapes: [
      { nameEn: "Ladakh & Karakoram", nameZh: "拉达克与喀喇昆仑山", typeEn: "High plateau", typeZh: "高海拔山地", lon: 77.5771, lat: 34.1526 },
      { nameEn: "Western Ghats", nameZh: "西高止山脉", typeEn: "Biodiversity hotspot", typeZh: "热带山地", lon: 76.5, lat: 11.5 },
    ],
  },
  ISL: {
    summaryEn:
      "A Nordic island straddling the Mid-Atlantic Ridge, Iceland is sculpted by active volcanoes, geothermal springs, basalt plateaus, and Europe's largest ice caps.",
    summaryZh:
      "坐落于大西洋中脊之上的北欧火山岛国，境内分布着活火山、地热温泉、玄武岩瀑布与瓦特纳等大型冰川，展现着活跃的地球构造运动。",
    landscapes: [
      { nameEn: "Vatnajökull Ice Cap", nameZh: "瓦特纳冰原", typeEn: "Glacier cap", typeZh: "冰川冰原", lon: -16.8, lat: 64.4 },
      { nameEn: "Þingvellir Rift", nameZh: "辛格韦德利裂谷", typeEn: "Tectonic rift", typeZh: "板块裂谷", lon: -21.129, lat: 64.2559 },
    ],
  },
  NOR: {
    summaryEn:
      "Stretching along the western Scandinavian Peninsula into the Arctic Circle, Norway is defined by deep glacial fjords, coastal archipelagos, and high mountain plateaus.",
    summaryZh:
      "位于斯堪的纳维亚半岛西部、深入北极圈的北欧国家，以冰川侵蚀形成的深邃峡湾、群岛海岸以及午夜太阳与极光景观闻名。",
    landscapes: [
      { nameEn: "Geirangerfjord", nameZh: "盖朗厄尔峡湾", typeEn: "Glacial fjord", typeZh: "冰川峡湾", lon: 7.2059, lat: 62.1008 },
      { nameEn: "Lofoten Archipelago", nameZh: "罗弗敦群岛", typeEn: "Arctic islands", typeZh: "北极圈群岛", lon: 13.62, lat: 68.2 },
    ],
  },
  PER: {
    summaryEn:
      "Spanning Pacific coastal desert, the high Andes, and the upper Amazon Basin, Peru is the heartland of Andean civilizations from Caral and Chavín to the Inca Empire.",
    summaryZh:
      "横跨太平洋沿岸沙漠、安第斯高耸山脉与亚马孙上游雨林，是卡拉尔、查文至印加帝国等安第斯古代文明的核心发源地。",
    landscapes: [
      { nameEn: "Cordillera Blanca", nameZh: "布兰卡山脉", typeEn: "Tropical Andes", typeZh: "热带安第斯雪山", lon: -77.52, lat: -9.12 },
      { nameEn: "Lake Titicaca", nameZh: "的的喀喀湖", typeEn: "High-altitude lake", typeZh: "高原湖泊", lon: -69.335, lat: -15.84 },
    ],
  },
  NZL: {
    summaryEn:
      "An island nation in the southwestern Pacific, New Zealand pairs active geothermal volcanic plateaus on the North Island with glaciated Southern Alps and fiords on the South Island.",
    summaryZh:
      "位于西南太平洋的岛国，北岛多地热与火山高原，南岛则以南阿尔卑斯山脉、冰川湖泊与峡湾地貌著称，融合毛利传统与太平洋岛屿文化。",
    landscapes: [
      { nameEn: "Aoraki / Mount Cook", nameZh: "库克山", typeEn: "Southern Alps", typeZh: "南阿尔卑斯山脉", lon: 170.1418, lat: -43.595 },
      { nameEn: "Milford Sound", nameZh: "米尔福德峡湾", typeEn: "Fiord", typeZh: "峡湾", lon: 167.9256, lat: -44.6414 },
    ],
  },
  ZAF: {
    summaryEn:
      "At the southern tip of Africa where the Atlantic and Indian Oceans meet, South Africa features coastal fynbos, the Drakensberg escarpment, arid Karoo plains, and rich cultural heritage.",
    summaryZh:
      "地处非洲大陆最南端、大西洋与印度洋交汇处，拥有桌山、德拉肯斯堡山脉与卡鲁高原等多样的生态景观与多元文化传统。",
    landscapes: [
      { nameEn: "Table Mountain", nameZh: "桌山", typeEn: "Sandstone plateau", typeZh: "平顶砂岩山", lon: 18.4098, lat: -33.9628 },
      { nameEn: "Drakensberg", nameZh: "德拉肯斯堡山脉", typeEn: "Escarpment", typeZh: "断崖山脉", lon: 29.27, lat: -29.38 },
    ],
  },
  CHE: {
    summaryEn:
      "A landlocked Alpine country at the crossroads of Western and Central Europe, Switzerland is shaped by high mountain passes, glacial lakes, and four national languages.",
    summaryZh:
      "位于中欧阿尔卑斯山脉腹地的内陆国，以高海拔山口、冰川与湖泊闻名，汇聚德、法、意与罗曼什四种官方语言文化。",
    landscapes: [
      { nameEn: "Matterhorn", nameZh: "马特洪峰", typeEn: "Pennine Alps", typeZh: "彭尼内阿尔卑斯山", lon: 7.6586, lat: 45.9763 },
      { nameEn: "Aletsch Glacier", nameZh: "阿莱奇冰川", typeEn: "Alpine glacier", typeZh: "阿尔卑斯冰川", lon: 8.076, lat: 46.44 },
    ],
  },
};
