import { InputError } from "./errors";
import { resolveCity } from "./geography";
import { photoScene } from "./photo-scene";
import type { ImageRequest, Resolution } from "./plugin";

const lenses = {
  mirror: "镜面自拍，画面只取一面镜子里的倒影。镜中可见一个人手持一部手机，脸部无遮挡。镜框外的手臂和设备都在画外。",
  direct: "前置自拍，直视镜头，手持设备及持机的手在画面外，真实前置相机视角。",
  third_person: "他人拍摄的自然人像，人物双手自然，保留周围环境。",
};
const framing = {
  closer: "靠近取景，突出眼前的细节和面料，保留一部分脸和衣领。",
  wider: "稍广角，带上人物周围的环境。",
  full: "竖幅全身照，鞋子和头顶留出空间。",
  portrait: "自然的半身人像。",
};
const settings = ["街边", "公园", "海边", "室外步行区", "咖啡馆", "窗边", "家中", "室内", "试衣镜前", "穿衣镜前",
  "street", "park", "beach", "cafe", "indoors", "mirror"] as const;

export interface CameraRequest {
  mode?: keyof typeof lenses;
  intent?: "current" | "history" | "creative";
  historyQuery?: string;
  composition?: keyof typeof framing;
  setting?: typeof settings[number];
  city?: string;
  caption?: string;
  aspectRatio?: string;
  resolution?: Resolution;
}
export interface SceneReadMeta {
  toolCallId: string;
  runId?: string;
  agentId: string;
  sessionKey: string;
  workspaceDir: string;
}
export type SceneReader = (
  query: { query: string; mode: "read_only_fast" | "read_only" },
  meta?: SceneReadMeta,
) => Promise<{ resolved: unknown; expectedEventId?: string }>;

export const cameraParameters = {
  type: "object", additionalProperties: false,
  properties: {
    mode: { type: "string", enum: Object.keys(lenses), description: "Front camera direct by default. mirror requires a real mirror. third_person only if explicitly requested." },
    intent: { type: "string", enum: ["current", "history", "creative"], description: "Defaults to current with Her. Use history to revisit an earlier moment. Creative scenes are independent." },
    composition: { type: "string", enum: Object.keys(framing), description: "closer for a detail, wider for surroundings, full for head to toe." },
    historyQuery: { type: "string", maxLength: 160, description: "Only for history. Describe the past activity, e.g. 试穿橘色风衣." },
    setting: { type: "string", enum: [...settings], description: "Required for creative or standalone shots only." },
    city: { type: "string", maxLength: 160, description: "Creative only. Use verified city name or CC/area/city. Never use a street address." },
    caption: { type: "string", maxLength: 120, description: "Only the exact caption the user explicitly requested. Never include a path or link." },
    aspectRatio: { type: "string", pattern: "^[0-9]+:[0-9]+$" },
    resolution: { type: "string", enum: ["1K", "2K", "4K"] },
  },
};

function invalid(): never {
  throw new InputError("INPUT_INVALID", "请按拍摄意图选择镜头和场景，回忆需指定过去的活动。");
}

function parseRequest(raw: unknown, linked: boolean): CameraRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid();
  for (const [name, value] of Object.entries(raw)) {
    if (!Object.hasOwn(cameraParameters.properties, name) || typeof value !== "string" || !value.trim() ||
        value.length > 160 || /[\p{Cc}\p{Cf}]/u.test(value)) invalid();
    const spec = cameraParameters.properties[name as keyof CameraRequest];
    if ("enum" in spec && !spec.enum.some(item => item === value)) invalid();
  }
  const args = raw as CameraRequest;
  if (args.caption && (args.caption.length > 120 || /(?:MEDIA:|https?:|file:|[\\/]|\[\[)/i.test(args.caption))) invalid();
  const intent = args.intent ?? (linked ? "current" : "creative");
  if ((intent === "history") !== !!args.historyQuery) invalid();
  if (intent === "creative" ? !args.setting : !linked || args.city || args.setting) invalid();
  return { ...args, intent };
}

// Translate descriptive fields to visible cues. Never put narration, memory, identifiers,
// location claims from free text or provider instructions into a photograph.
function fragments(value: string | undefined, allowed: RegExp): string[] {
  return [...new Set(value?.match(allowed) ?? [])].slice(0, 9);
}

type PhotoSeason = "spring" | "summer" | "autumn" | "winter";
type PhotoPhase = "morning" | "afternoon" | "dusk" | "night";

interface PhotoTiming {
  season?: PhotoSeason;
  phase?: PhotoPhase;
}

const VALID_SEASONS: ReadonlySet<string> = new Set(["spring", "summer", "autumn", "winter"]);
const SOUTHERN_TZ_RE = /^(?:Australia\/|Pacific\/Auckland|America\/Argentina|America\/Santiago|Africa\/Johannesburg)/i;

function inferSeasonFromMonth(month: number, southern: boolean): PhotoSeason {
  const northern: PhotoSeason = month === 12 || month <= 2
    ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
  if (!southern) return northern;
  const flip: Record<PhotoSeason, PhotoSeason> = {
    winter: "summer", summer: "winter", spring: "autumn", autumn: "spring",
  };
  return flip[northern];
}

function resolvePhotoTiming(
  visual: { season?: string; localTime?: string; observedTime?: string; calendarDate?: string; timezone?: string; timeOfDay?: string },
  geography?: ImageRequest["geography"],
): PhotoTiming {
  const clockIso = visual.observedTime ?? visual.localTime;
  let season: PhotoSeason | undefined;
  const rawSeason = visual.season?.toLowerCase();
  if (rawSeason && VALID_SEASONS.has(rawSeason)) {
    season = rawSeason as PhotoSeason;
  } else {
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(clockIso ?? visual.calendarDate ?? "");
    if (dateMatch?.[2]) {
      const month = Number(dateMatch[2]);
      if (month >= 1 && month <= 12) {
        const city = geography ? resolveCity(geography) : undefined;
        const southern = city?.latitude !== undefined
          ? city.latitude < 0
          : Boolean(visual.timezone && SOUTHERN_TZ_RE.test(visual.timezone));
        season = inferSeasonFromMonth(month, southern);
      }
    }
  }

  let phase: PhotoPhase | undefined;
  const timeMatch = /T(\d{2}):(\d{2})/.exec(clockIso ?? "");
  if (timeMatch?.[1]) {
    const hour = Number(timeMatch[1]);
    if (hour >= 0 && hour <= 23) {
      const nightStart = season === "winter" ? 18 : season === "summer" ? 20 : 19;
      const morningStart = season === "summer" ? 5 : 6;
      const duskStart = season === "summer" ? 18 : 17;
      if (hour >= nightStart || hour < morningStart) phase = "night";
      else if (hour >= duskStart) phase = "dusk";
      else if (hour < 12) phase = "morning";
      else phase = "afternoon";
    }
  } else if (visual.timeOfDay) {
    const tod = visual.timeOfDay.toLowerCase();
    if (tod === "night") phase = "night";
    else if (tod === "evening") phase = "dusk";
    else if (tod === "morning") phase = "morning";
    else if (tod === "afternoon") phase = "afternoon";
  }

  return { season, phase };
}

const ENGLISH_PROP_MAP: ReadonlyArray<[RegExp, string]> = [
  [/\bwindow frame\b/i, "窗框"],
  [/\bdesk\b/i, "书桌"],
  [/\bnotebook\b/i, "笔记本"],
  [/\bcoffee cup\b/i, "咖啡杯"],
  [/\bcup\b/i, "杯子"],
  [/\btrees?\b/i, "树影"],
  [/\bwalkway\b/i, "步道"],
  [/\bsports gear\b/i, "运动装备"],
  [/\blamp\b/i, "台灯"],
  [/\bbookshelf\b/i, "书架"],
  [/\bsofa\b/i, "沙发"],
  [/\bplants?\b/i, "绿植"],
  [/\bcurtains?\b/i, "窗帘"],
];

const DAYLIGHT_LIGHT_RE = /日光|阳光|夕阳|自然光|晨光|落日|黄昏|午后侧光|daylight/i;
const ARTIFICIAL_INDOOR_LIGHT_RE = /暖白顶灯|暖白光|顶灯|台灯|室内.*?灯|暖色.*?灯|灯光/i;

function extractLightingCues(lighting: string | undefined, phase?: PhotoPhase): string[] {
  const cues: string[] = [];
  if (lighting) {
    cues.push(...fragments(
      lighting,
      /暖白顶灯|暖白光|午后侧光|暖橙色落日逆光|自然光|日光|阳光|顶灯|暖光|冷光|柔光|灯光|昏黄|明亮|晨光|夕阳|夜景|柔和|daylight|soft light|warm light/gi,
    ));
    if (/soft warm indoor lamp light with dark night outside/i.test(lighting)) {
      cues.push("夜晚室内暖色灯光，窗外夜色已黑");
    } else if (/soft warm indoor lamp light|warm indoor evening light|indoor night light/i.test(lighting)) {
      cues.push("室内柔和暖色灯光");
    } else if (/soft ambient street lighting at night|night street/i.test(lighting)) {
      cues.push("夜晚室外柔和街灯");
    } else if (phase !== "night") {
      if (/warm sunset backlight through window/i.test(lighting)) cues.push("黄昏窗边暖光");
      else if (/warm golden-hour outdoor light/i.test(lighting)) cues.push("傍晚户外暖光");
      else if (/soft natural window light/i.test(lighting)) cues.push("柔和窗边自然光");
      else if (/natural soft indoor daylight/i.test(lighting)) cues.push("柔和室内自然光");
      else if (/crisp morning daylight/i.test(lighting)) cues.push("清爽晨间自然光");
      else if (/bright natural outdoor daylight/i.test(lighting)) cues.push("自然日光");
    }
  }
  const deduped = [...new Set(cues)];
  return phase === "night" ? deduped.filter(cue => !DAYLIGHT_LIGHT_RE.test(cue)) : deduped;
}

function surroundings(
  location: string,
  props: readonly (string | undefined)[],
  lighting?: string,
  timing?: PhotoTiming,
  view?: string,
) {
  const places = fragments(location, /(?:女装店|试衣间|全身镜前|试衣镜前|穿衣镜前|洗手台|购物中心|室外步行区|街边|步道|公园|咖啡馆|餐厅|航站楼|候机厅|机舱|车厢|座位旁|车内|车站|站台|家中|餐桌旁|客厅|厨房|卧室|书房|阁楼|工作区|小憩角|长桌旁|书桌旁|窗边|窗台|阳台|浴室|床边|玄关|书店|办公室|工作室|画室|健身房|球馆|海边|沙滩|商场|街道|室内|户外|走廊|kitchen|bedroom|living room|study|studio|loft|attic|balcony|window|cafe|park|street|office|beach|train|cabin|fitting room)/gi);
  const propsText = props.filter((p): p is string => Boolean(p)).join(" ");
  const zhObjects = fragments(propsText, /衣架|试衣凳|落地窗|绿植|木桌|沙发|画架|画板|台灯|书架|书本|书桌|咖啡杯|水杯|杯子|购物袋|长椅|行李箱|路灯|台阶|树影|地毯|抱枕|茶几|窗帘|窗框|橱窗|花盆|笔记本/g);
  const enObjects: string[] = [];
  for (const [pattern, label] of ENGLISH_PROP_MAP) {
    if (pattern.test(propsText) && !zhObjects.includes(label)) enObjects.push(label);
  }
  const objects = [...new Set([...zhObjects, ...enObjects])].slice(0, 9);
  if (places.length === 0 && objects.length === 0) return "";
  const light = extractLightingCues(lighting, timing?.phase);

  const hasWindow = /窗|阳台|window|balcony/i.test(`${location} ${propsText}`);
  if (timing?.phase === "night") {
    if (view === "outdoor") {
      if (!light.some(cue => /夜晚|夜景|街灯/.test(cue))) {
        light.push("夜晚户外，天色已黑，柔和街灯夜景光线");
      }
    } else if (light.some(cue => ARTIFICIAL_INDOOR_LIGHT_RE.test(cue))) {
      if (!light.some(cue => /夜晚|夜色/.test(cue))) {
        light.push(hasWindow ? "夜晚室内，窗外天色已黑，无白昼阳光" : "夜晚室内");
      }
    } else {
      light.push(hasWindow ? "夜晚室内，窗外天色已黑，柔和暖色室内灯光，无白昼阳光" : "夜晚室内，柔和暖色室内灯光");
    }
  } else if (timing?.phase === "dusk" && light.length === 0) {
    light.push(view === "outdoor" ? "傍晚天色渐暗，柔和黄昏光" : "傍晚室内柔和暖光");
  }

  const seasonCue = timing?.season === "winter"
    ? [view === "outdoor" ? "冬季户外氛围" : "冬季室内氛围"]
    : [];

  return [...places, ...objects, ...light, ...seasonCue].join("，");
}

const color = /(?:深|浅|暗|亮|粉|雾|奶|炭|米|藏|天|墨|烟|海军|酒)?(?:黑|白|棕|灰|蓝|红|绿|黄|青|橙|橘|紫|粉|金|银|杏|驼|卡其|燕麦|姜|奶油|薄荷|珊瑚|咖啡|焦糖|米|褐)色?/;
const fabric = /(?:白底细黑条纹|黑白条纹|格纹|条纹|碎花|立领|帆布|速干|软底|棉质|高腰|灯芯绒|毛呢|法兰绒|棉麻|麂皮|皮革|水洗|厚实|加绒|抓绒|羊羔毛|摇粒绒|保暖|棉|系带|薄款|中长款|长|短|纯棉|羊毛|亚麻|针织|宽松|长款|短款|休闲|圆领|高领|长袖|短袖|连帽|牛仔|皮质|真丝|轻薄|运动|修身|直筒|阔腿|工装|丝绒|羊绒|开襟|素色)/;
const garment = /(?:风衣|针织开衫|针织衫|毛衣|毛呢大衣|羊绒衫|长袖T恤|打底衫|套头衫|家居外套|衬衫|卫衣|大衣|棉服|T恤|外套|夹克|西装|马甲|羽绒服|牛仔裤|长裤|短裤|裤子?|连衣裙|半身裙|裙子?|家居服|居家服|睡衣|运动服|球衣|背心|上衣|开衫|围巾|运动鞋|球鞋|板鞋|跑鞋|平底鞋|休闲鞋|皮鞋|凉鞋|拖鞋|短靴|长靴|靴子|布鞋|帽子|眼镜|托特包|双肩包|挎包)/;
const englishOutfit = /(?:white|cream|navy|orange|black|red|blue|green|gray|brown|beige)?\s*(?:trench coat|shirt|sweater|blouse|jeans|sundress|dress|pants|shorts|skirt|jacket|hoodie|t-shirt|coat)/;
const outfit = new RegExp("(?:" + color.source + "的?)?" + fabric.source + "{0,3}" + garment.source + "|" + englishOutfit.source, "gi");
const ALT_SEP_RE = /^\s*(?:或者?|\/|or)\s*(?:一?[件条套双身]|旧|新|轻薄|宽松|柔软|厚实){0,3}\s*$/i;
const WARM_GARMENT_RE = /毛衣|针织|卫衣|长袖|开衫|外套|夹克|风衣|大衣|羽绒|棉服|家居服|居家服|睡衣|法兰绒|抓绒|摇粒绒|毛呢|羊绒|围巾|sweater|coat|jacket|hoodie/i;
const THIN_SUMMER_WEAR_RE = /T恤|短袖|亚麻衬衫|背心|吊带|连衣裙|吊带裙|短裙|无袖|短裤|t-shirt|sundress|shorts/i;

function clothing(value: string, season?: PhotoSeason, view?: string) {
  if (value === "日常穿着") return value;
  const matches = [...value.matchAll(outfit)];
  const collapsed: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i]!;
    const currentText = current[0].trim();
    const prev = matches[i - 1];
    if (prev && collapsed.length > 0) {
      const gap = value.slice((prev.index ?? 0) + prev[0].length, current.index ?? 0);
      if (ALT_SEP_RE.test(gap)) {
        // Collapse inline "A或B" alternatives to one coherent piece instead of stacking both.
        if (season === "winter") {
          const prevText = collapsed[collapsed.length - 1]!;
          const prevWarm = WARM_GARMENT_RE.test(prevText) || /衬衫/.test(prevText);
          const currWarm = WARM_GARMENT_RE.test(currentText) || /衬衫/.test(currentText);
          if (currWarm && !prevWarm) collapsed[collapsed.length - 1] = currentText;
        }
        continue;
      }
    }
    if (!collapsed.includes(currentText)) collapsed.push(currentText);
  }
  const garments = collapsed.slice(0, 9);
  // A fitting can keep the original outfit for restoration after returning the item.
  const outer = /(?:风衣|外套|夹克|大衣|羽绒服|棉服|coat|jacket)$/i;
  let resolved = garments;
  if (value.includes("，内搭") && outer.test(garments[0] ?? "")) {
    resolved = garments.filter((piece, i) => i === 0 || !outer.test(piece));
  }
  if (
    season === "winter" &&
    resolved.length > 0 &&
    !resolved.some(piece => WARM_GARMENT_RE.test(piece)) &&
    resolved.some(piece => THIN_SUMMER_WEAR_RE.test(piece))
  ) {
    resolved = [...resolved, view === "outdoor" ? "外搭保暖冬装外套" : "外搭宽松保暖针织开衫"];
  }
  return resolved.join("，");
}

export async function composeCameraRequest(
  raw: unknown,
  read: SceneReader | undefined,
  aesthetic?: string,
  meta?: SceneReadMeta,
) {
  const args = parseRequest(raw, !!read);
  const mode = args.mode ?? "direct";
  const parts = ["以参考图中的同一个人为主体，保持面部特征和发型。自然生活照，真实光影，避免文字水印和拼图。", lenses[mode]];
  let geography: ImageRequest["geography"];
  let eventId: string | undefined;
  let timing: PhotoTiming | undefined;
  if (args.intent === "creative") {
    if (mode === "mirror" && !/镜|mirror/.test(args.setting!)) throw new InputError("MIRROR_UNKNOWN", "请选择有镜子的创作场景。");
    if (args.city) {
      const city = resolveCity({ city: args.city });
      if (!city) throw new InputError("CITY_UNVERIFIED", "这个城市无法唯一核实，请补充国家或省州。");
      geography = { source: "explicit", city: city.selector, id: city.id, visible: /街边|公园|海边|步行区|street|park|beach/.test(args.setting!) };
    }
    parts.push(args.setting!);
  } else {
    if (!read) invalid();
    const lookup = args.intent === "history"
      ? { query: args.historyQuery!, mode: "read_only" as const } : { query: "现在", mode: "read_only_fast" as const };
    const result = await read(lookup, meta);
    const scene = photoScene({ intent: args.intent, ...result });
    if (scene.status !== "ready" || !scene.eventId) throw new InputError("SCENE_MISSING", "没有找到可确认的拍摄现场。");
    if (mode === "mirror" && scene.capture.mirror !== "available") {
      throw new InputError("MIRROR_UNKNOWN", "还没确认这里有镜子，可以换成前置自拍。");
    }
    eventId = scene.eventId;
    const { visual } = scene;
    timing = resolvePhotoTiming(visual, scene.geography);
    const wear = clothing(visual.appearance, timing.season, scene.capture.view);
    const room = surroundings(visual.location, visual.props, visual.lighting, timing, scene.capture.view);
    if (!wear || !room) throw new InputError("VISUAL_MISSING", "还无法确定此刻的穿着和周围环境。");
    parts.push(room, wear);
    if (/敞开/.test(visual.appearance)) parts.push("外套敞开");
    if (/袖口略盖手背/.test(visual.appearance)) parts.push("袖口略盖手背");
    if (scene.capture.view === "outdoor" && scene.geography) {
      geography = scene.geography;
      if (scene.place) parts.push(scene.place.name);
    }
  }
  const composition = args.composition ?? (mode === "mirror" ? "full" : "portrait");
  parts.push(mode === "mirror" && composition === "closer"
    ? "靠近取景。镜中只拍到腰以上，空着的手抬到胸前让袖口朝向镜面，重点对焦袖口，保留面部和衣领。"
    : framing[composition]);
  const stylePattern = timing?.phase === "night"
    ? /低饱和|柔和|自然|简洁|复古|干净|松弛|暖色|muted tones|minimalism/gi
    : /低饱和|明快|柔和|自然|简洁|复古|干净|松弛|暖色|清爽|清新|muted tones|minimalism/gi;
  const style = fragments(aesthetic, stylePattern);
  if (style.length) parts.push("色调" + style.join("、"));
  const image: ImageRequest = { schemaVersion: 1, prompt: parts.join("\n"), geography,
    aspectRatio: args.aspectRatio, resolution: args.resolution };
  return { image, eventId, caption: args.caption, mode, intent: args.intent };
}
