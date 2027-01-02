import { InputError } from "./errors";
import { resolveCity, type CityQuery } from "./geography";

export interface PhotoCity extends CityQuery {
  source: "explicit" | "timeline" | "persona";
  visible?: boolean;
}

const fields = new Set(["source", "city", "country", "area", "timezone", "id", "visible"]);

// The Agent owns the composition. Geography has exactly one insertion point,
// shared by chat preparation and direct same-host image generation.
export function photoPrompt(prompt: string, geography?: PhotoCity): string {

  if (geography === undefined) return prompt;
  if (!geography || typeof geography !== "object" || Array.isArray(geography) ||
      Object.keys(geography).some(key => !fields.has(key)) ||
      !["explicit", "timeline", "persona"].includes(geography.source) ||
      typeof geography.city !== "string" ||
      (geography.visible !== undefined && typeof geography.visible !== "boolean")) {
    throw new InputError("INPUT_INVALID", "Use a city name, source and optional location qualifiers.");
  }
  const city = resolveCity(geography);
  if (!city && geography.source === "explicit") {
    throw new InputError("CITY_UNVERIFIED", "The requested city is unknown, ambiguous or inconsistent with its qualifiers.");
  }
  if (!city || geography.visible === false) return prompt;
  return prompt + "\nCity setting: " + city.label + ".";
}
