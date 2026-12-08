import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

// Half of the image span in degrees of latitude. 0.0003 deg is about 33 m,
// so the image covers roughly a 66 m (215 ft) square around the address.
const HALF_SPAN_LAT = 0.0003;

export function hasLiveKey() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Geocoding ----------

export async function geocode(address) {
  const nominatim = await geocodeNominatim(address).catch(() => null);
  if (nominatim) return nominatim;
  const census = await geocodeCensus(address).catch(() => null);
  if (census) return census;
  return null;
}

// OpenStreetMap often has building-level points for US addresses. Only accept
// a result when it resolves to a specific building so we don't center on a road.
async function geocodeNominatim(address) {
  const url =
    "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=" +
    encodeURIComponent(address);
  const res = await fetchWithTimeout(
    url,
    { headers: { "User-Agent": "RoofScout prototype (Stanford TECH 41 class project)" } },
    6000
  );
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;
  const r = data[0];
  // House level results come back as category "place" with type "house",
  // or as category "building". Anything else is a road or an area.
  const precise =
    r.category === "building" ||
    r.type === "house" ||
    ["house", "building"].includes(r.addresstype);
  if (!precise) return null;
  return {
    lat: parseFloat(r.lat),
    lng: parseFloat(r.lon),
    matchedAddress: r.display_name,
    source: "OpenStreetMap Nominatim",
    precision: "rooftop",
  };
}

// The US Census geocoder is reliable and free but interpolates along the
// street centerline, so the point may sit in front of the house.
async function geocodeCensus(address) {
  const url =
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" +
    encodeURIComponent(address);
  const res = await fetchWithTimeout(url, {}, 9000);
  if (!res.ok) return null;
  const data = await res.json();
  const m = data?.result?.addressMatches?.[0];
  if (!m) return null;
  return {
    lat: m.coordinates.y,
    lng: m.coordinates.x,
    matchedAddress: m.matchedAddress,
    source: "US Census Geocoder",
    precision: "street",
  };
}

// ---------- Imagery ----------

export function imageryUrl(lat, lng, size = 800) {
  const dLat = HALF_SPAN_LAT;
  const dLng = HALF_SPAN_LAT / Math.cos((lat * Math.PI) / 180);
  const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat]
    .map((n) => n.toFixed(6))
    .join(",");
  return (
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export" +
    `?bbox=${bbox}&bboxSR=4326&imageSR=3857&size=${size},${size}&format=jpg&f=image`
  );
}

export async function fetchImagery(lat, lng) {
  const url = imageryUrl(lat, lng);
  const res = await fetchWithTimeout(url, {}, 15000);
  if (!res.ok) throw new Error(`Imagery request failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { base64: buf.toString("base64"), url };
}

// ---------- Claude vision analysis ----------

const SYSTEM_PROMPT = `You are RoofScout, an AI roofing lead analyst. You look at one overhead satellite image of a residential property and estimate the condition of the roof at the center of the image, the way an experienced roofing estimator would when pre-qualifying a lead from aerial imagery.

Be honest about the limits of overhead imagery. If the roof looks fine, say so and give it a low lead priority. Never invent damage. Respond with a single JSON object only. No prose, no markdown, no code fences.`;

function buildUserPrompt(address, precision) {
  const centerNote =
    precision === "street"
      ? " The point was interpolated from the street centerline, so the target home is the residential rooftop nearest the center of the image."
      : " The target home is at the center of the image.";
  return `Property address: ${address}
Image: roughly 215 ft square overhead satellite view.${centerNote} Assess that roof.

Return exactly this JSON shape:
{
  "target_description": "one sentence saying which rooftop you assessed and where it sits in the image",
  "roof_condition_score": integer 0 to 100 where 100 is like new,
  "condition_label": "Excellent" | "Good" | "Fair" | "Poor" | "Critical",
  "lead_priority": "Hot" | "Warm" | "Cold",
  "roof_material_guess": "short string",
  "estimated_age_range": "short string such as 10 to 15 years",
  "observations": ["3 to 6 short factual things you can actually see"],
  "visible_issues": ["issues that suggest repair or replacement, or an empty array"],
  "estimated_roof_area_sqft": integer or null,
  "estimated_job_range_usd": {"low": integer, "high": integer} or null,
  "recommended_service": "short string such as Inspection, Repair, Replacement, or No action",
  "confidence": "low" | "medium" | "high",
  "homeowner_proposal": "A friendly letter of 90 to 130 words to the homeowner from a local roofing contractor. Mention what was noticed from aerial imagery and offer a free inspection. Use the placeholders [Contractor Name] and [Phone]. Do not use dashes or semicolons.",
  "contractor_pitch": "one or two sentences telling a roofing contractor why this lead is or is not worth a call"
}`;
}

export async function analyzeWithClaude({ address, imageBase64, precision }) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 1500,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: imageBase64 },
          },
          { type: "text", text: buildUserPrompt(address, precision) },
        ],
      },
    ],
  });
  const text = msg.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  return parseJsonObject(text);
}

function parseJsonObject(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Model did not return JSON");
  return JSON.parse(text.slice(start, end + 1));
}

// ---------- Demo mode (no API key) ----------

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const DEMO_PROFILES = [
  {
    scoreMin: 36,
    scoreMax: 52,
    condition_label: "Poor",
    lead_priority: "Hot",
    roof_material_guess: "Asphalt shingle",
    estimated_age_range: "18 to 25 years",
    observations: [
      "Uneven color across the main slopes",
      "Dark streaking along the north facing slope",
      "Lighter patches near the ridge consistent with granule loss",
      "No tarps, holes, or missing sections visible",
    ],
    visible_issues: [
      "Widespread discoloration consistent with granule loss",
      "Possible shingle curling near the eaves",
    ],
    areaMin: 2100,
    areaMax: 2600,
    job: { low: 9500, high: 16500 },
    recommended_service: "Replacement estimate",
    confidence: "medium",
    issueSummary: "uneven coloring and wear patterns that often come with an aging shingle roof",
    contractor_pitch:
      "Strong lead. The wear pattern suggests a roof near the end of its life and the homeowner likely has not been contacted yet.",
  },
  {
    scoreMin: 54,
    scoreMax: 64,
    condition_label: "Fair",
    lead_priority: "Warm",
    roof_material_guess: "Asphalt shingle",
    estimated_age_range: "12 to 18 years",
    observations: [
      "A mismatched shingle patch on the rear slope",
      "Leaf and branch debris collected in the main valley",
      "Satellite dish mounted near the ridge",
      "Flashing around the chimney appears intact",
    ],
    visible_issues: [
      "Prior patch repair suggests a leak history",
      "Debris in the valley can trap water",
    ],
    areaMin: 1800,
    areaMax: 2300,
    job: { low: 1200, high: 4500 },
    recommended_service: "Repair and inspection",
    confidence: "medium",
    issueSummary: "a previous patch repair and debris building up in the roof valley",
    contractor_pitch:
      "Worth a call. A past repair plus trapped debris usually means the homeowner already knows the roof needs attention.",
  },
  {
    scoreMin: 78,
    scoreMax: 90,
    condition_label: "Good",
    lead_priority: "Cold",
    roof_material_guess: "Architectural shingle",
    estimated_age_range: "3 to 8 years",
    observations: [
      "Uniform color across all slopes",
      "Clean valleys with no debris",
      "Crisp ridge lines and straight eaves",
      "No staining or patching visible",
    ],
    visible_issues: [],
    areaMin: 2000,
    areaMax: 2800,
    job: null,
    recommended_service: "No action",
    confidence: "medium",
    issueSummary: "a roof that appears to be in good shape",
    contractor_pitch:
      "Low priority. The roof looks recent and well kept, so save the outreach budget for other addresses.",
  },
  {
    scoreMin: 64,
    scoreMax: 74,
    condition_label: "Fair",
    lead_priority: "Warm",
    roof_material_guess: "Standing seam metal",
    estimated_age_range: "15 to 25 years",
    observations: [
      "Light oxidation on several panels",
      "Shading and possible moss on the north side",
      "Seams and fasteners look straight",
      "Gutters appear full at the rear corner",
    ],
    visible_issues: ["Minor surface oxidation", "Possible moss growth on the shaded slope"],
    areaMin: 1900,
    areaMax: 2500,
    job: { low: 800, high: 2500 },
    recommended_service: "Maintenance inspection",
    confidence: "low",
    issueSummary: "some surface oxidation and shaded areas where moss may be starting",
    contractor_pitch:
      "Moderate lead. Metal roofs last a long time but this one may be due for cleaning and a seam check.",
  },
];

export function demoAnalysis(address) {
  const h = hashString(address.toLowerCase());
  const p = DEMO_PROFILES[h % DEMO_PROFILES.length];
  const score = p.scoreMin + (h % (p.scoreMax - p.scoreMin + 1));
  const area = p.areaMin + ((h >>> 8) % (p.areaMax - p.areaMin + 1));
  const proposal = `Hello neighbor,

While reviewing recent aerial imagery of homes in your area, our team noticed that the roof at ${address} shows ${p.issueSummary}. ${
    p.job
      ? "These are common signs that a small repair now can prevent a much larger expense later."
      : "We still like to confirm that in person, because small problems are hard to see from above."
  }

We would like to offer a free, no obligation roof inspection. We will walk the roof, document what we find with photos, and give you a clear written estimate. If everything looks good, we will tell you that too.

Call or text [Phone] to schedule. Thank you for your time.

[Contractor Name]`;

  return {
    target_description:
      "Demo mode. The rooftop nearest the center of the image was treated as the target home.",
    roof_condition_score: score,
    condition_label: p.condition_label,
    lead_priority: p.lead_priority,
    roof_material_guess: p.roof_material_guess,
    estimated_age_range: p.estimated_age_range,
    observations: p.observations,
    visible_issues: p.visible_issues,
    estimated_roof_area_sqft: area,
    estimated_job_range_usd: p.job,
    recommended_service: p.recommended_service,
    confidence: p.confidence,
    homeowner_proposal: proposal,
    contractor_pitch: p.contractor_pitch,
  };
}

// ---------- Neighborhood scan ----------

// Wider view. 0.0009 deg of latitude is about 100 m, so the image covers
// roughly a 200 m (650 ft) square and a dozen or more homes.
const HOOD_HALF_SPAN_LAT = 0.0009;

export function neighborhoodBbox(lat, lng) {
  const dLat = HOOD_HALF_SPAN_LAT;
  const dLng = HOOD_HALF_SPAN_LAT / Math.cos((lat * Math.PI) / 180);
  return { latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng };
}

export async function fetchNeighborhoodImagery(lat, lng, size = 1200) {
  const b = neighborhoodBbox(lat, lng);
  const bbox = [b.lngMin, b.latMin, b.lngMax, b.latMax].map((n) => n.toFixed(6)).join(",");
  const url =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export" +
    `?bbox=${bbox}&bboxSR=4326&imageSR=3857&size=${size},${size}&format=jpg&f=image`;
  const res = await fetchWithTimeout(url, {}, 20000);
  if (!res.ok) throw new Error(`Imagery request failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { base64: buf.toString("base64"), url, bbox: b };
}

function neighborhoodPrompt(address) {
  return `This is an overhead satellite image about 650 feet on each side of a residential area near ${address}. Look at every visible rooftop and pick out up to 6 roofs that look most likely to need repair or replacement. Signs include uneven or faded color, dark staining or streaking, patched or mismatched sections, moss or debris, visible wear along ridges and valleys, tarps, or sagging. Ignore roads, driveways, pools, sheds, and commercial buildings. If nothing looks bad, return an empty list and say so.

Return exactly this JSON shape:
{
  "summary": "one or two sentences about the overall roof condition in this area",
  "roofs_seen_estimate": integer,
  "flagged": [
    {
      "x_pct": number from 0 to 100 measured from the left edge to the center of the roof,
      "y_pct": number from 0 to 100 measured from the top edge to the center of the roof,
      "score": integer 0 to 100 where 100 is like new,
      "priority": "Hot" | "Warm",
      "roof_description": "short, which house and what it looks like, for example gray gable roof just right of center",
      "reason": "what you can see that suggests wear"
    }
  ]
}
Order flagged from worst to best. Be careful with the positions. They are used to draw a circle on the image.`;
}

export async function analyzeNeighborhoodWithClaude({ address, imageBase64 }) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 1800,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageBase64 } },
          { type: "text", text: neighborhoodPrompt(address) },
        ],
      },
    ],
  });
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  const out = parseJsonObject(text);
  out.flagged = Array.isArray(out.flagged) ? out.flagged.slice(0, 6) : [];
  return out;
}

export function demoNeighborhood() {
  return {
    summary:
      "Demo mode. Most roofs in this view look uniform, with three that show the kind of discoloration and patching worth a closer look.",
    roofs_seen_estimate: 14,
    flagged: [
      { x_pct: 32, y_pct: 41, score: 44, priority: "Hot", roof_description: "Gable roof left of center", reason: "Uneven color and dark streaking on the south slope" },
      { x_pct: 58, y_pct: 63, score: 57, priority: "Warm", roof_description: "Hip roof below and right of center", reason: "Mismatched patch near the rear valley" },
      { x_pct: 71, y_pct: 28, score: 61, priority: "Warm", roof_description: "Long ranch roof in the upper right", reason: "Debris and shading along the north valley" },
    ],
  };
}

// Reverse geocode a flagged point to a street address so it can be scanned in detail.
export async function reverseGeocode(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`;
  const res = await fetchWithTimeout(
    url,
    { headers: { "User-Agent": "RoofScout prototype (Stanford TECH 41 class project)" } },
    6000
  );
  if (!res.ok) return null;
  const d = await res.json();
  const a = d?.address || {};
  if (!a.road) return null;
  const city = a.city || a.town || a.village || a.suburb || a.county || "";
  const line1 = a.house_number ? `${a.house_number} ${a.road}` : `near ${a.road}`;
  return {
    short: line1,
    full: `${line1}, ${city}, ${a.state || ""} ${a.postcode || ""}`.replace(/\s+,/g, ",").replace(/\s+/g, " ").trim(),
    exact: Boolean(a.house_number),
  };
}

export function pctToLatLng(bbox, x_pct, y_pct) {
  const lat = bbox.latMax - (y_pct / 100) * (bbox.latMax - bbox.latMin);
  const lng = bbox.lngMin + (x_pct / 100) * (bbox.lngMax - bbox.lngMin);
  return { lat, lng };
}
