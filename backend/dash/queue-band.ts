//Responsible for the queue rules and the coloring of the bands

import type { RestaurantStatus } from "../restaurant.ts";

export type QueueBand = "short" | "building" | "long";

export const BUILDING_AT = 3;
export const LONG_AT = 6;

// a paused restaurant is long whatever the queue says
export function queueBand(
  queueLength: number,
  status: RestaurantStatus,
): QueueBand {
  if (status === "paused") return "long";
  if (queueLength >= LONG_AT) return "long";
  if (queueLength >= BUILDING_AT) return "building";
  return "short";
}
